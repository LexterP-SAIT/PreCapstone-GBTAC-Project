
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * Building Simulation prototype - one file, zero dependencies.
 * Run with:   java Server.java
 *
 * Flow: browser form -> POST /api/simulate -> every combination of the ticked options is generated.
 * Options that change the building (building type, ceiling, windows, airtightness, walls) need an EnergyPlus run;
 * each distinct set is simulated in parallel. Heating system, ventilation, hot water and DWHR are applied afterwards
 * in Java (efficiency + emission factors), so many combinations come from few EnergyPlus runs.
 */
public class Server {

    // ---------- Data model ----------
    /** One selectable option. value/value2/fuel mean different things per variable (see options/design_options.csv). */
    record Opt(String variable, String key, String label, double value, double value2, String fuel, String source) {}
    record Load(double heatKwh, double coolKwh, String error) {}
    /** variable id, display title (the order here is the order on screen, in the chart and in the exports) */
    record Var(String id, String title) {}

    static final List<Var> VARS = List.of(
        new Var("building_type", "Building type"),
        new Var("ceiling", "Ceiling R-value"),
        new Var("shgc", "SHGC"),
        new Var("uvalue", "Window U-value"),
        new Var("dwhr", "DWHR"),
        new Var("heating", "Heating-cooling"),
        new Var("ventilation", "Vent. heat recovery"),
        new Var("airtightness", "Airtightness (ACH50)"),
        new Var("wall", "Wall R-value"),
        new Var("dhw", "Hot water system"));
    static final Map<String, LinkedHashMap<String, Opt>> OPTS = new LinkedHashMap<>();
    static final Properties FACTORS = new Properties();

    // ---------- Modelling values (loaded from options/factors.properties; these are only fallbacks) ----------
    static double STOREY_HEIGHT_M, WWR, HEAT_SETPOINT_C, COOL_SETPOINT_C, INTERNAL_GAIN_W, N_FACTOR;
    static double VENT_ACH, VENT_BASE_C, VENT_FAN_W_PER_LS, AIR_WH_PER_M3K;
    static double DHW_LITRES, DHW_INLET_C, DHW_SET_C, DWHR_SHARE;
    static double HEATING_DEGREE_HOURS;        // from the weather file, K.h below VENT_BASE_C
    static final double R_TO_RSI = 1.0 / 5.678;
    static final double J_TO_KWH = 1.0 / 3_600_000.0;
    static final int MAX_SIMS = 48;            // EnergyPlus runs per project
    static final int MAX_COMBOS = 5000;        // design combinations per project

    // ---------- Batch (= one saved project) ----------
    static class Batch {
        String id, nameJson, createdAt;
        int totalSims;
        final AtomicInteger simsDone = new AtomicInteger();
        volatile String finalJson;   // set once finished (and saved to disk)
    }

    static final Properties cfg = new Properties();
    static final Map<String, Batch> batches = new ConcurrentHashMap<>();
    static ExecutorService pool;
    static Path DATA = Path.of("data");

    public static void main(String[] args) throws Exception {
        try (var in = Files.newInputStream(Path.of("config.properties"))) { cfg.load(in); }
        String ep = cfg.getProperty("energyplus.path", "").trim();
        String epw = cfg.getProperty("weather.file", "").trim();
        if (!Files.isRegularFile(Path.of(ep))) fail("EnergyPlus not found at: " + ep + "\n  -> edit energyplus.path in config.properties");
        if (!Files.isRegularFile(Path.of(epw))) fail("Weather file not found at: " + epw + "\n  -> edit weather.file in config.properties");

        int threads = Integer.parseInt(cfg.getProperty("threads", "4"));
        pool = Executors.newFixedThreadPool(threads);
        loadOptions();
        HEATING_DEGREE_HOURS = readHeatingDegreeHours(Path.of(epw), VENT_BASE_C);
        System.out.printf(Locale.ROOT, "Weather file: %.0f heating degree-days below %.0f C (used for the ventilation load).%n", HEATING_DEGREE_HOURS / 24, VENT_BASE_C);
        Files.createDirectories(DATA.resolve("batches"));
        Files.createDirectories(DATA.resolve("runs"));
        loadSavedBatches();

        int port = Integer.parseInt(cfg.getProperty("port", "8080"));
        HttpServer http = HttpServer.create(new InetSocketAddress(port), 0);
        http.createContext("/", Server::handleStatic);
        http.createContext("/api/options", ex -> send(ex, 200, "application/json", optionsJson()));
        http.createContext("/api/simulate", Server::handleSimulate);
        http.createContext("/api/batches", ex -> send(ex, 200, "application/json", batchListJson()));
        http.createContext("/api/batch", Server::handleBatch);
        http.createContext("/api/export", Server::handleExport);
        http.setExecutor(Executors.newCachedThreadPool()); // a long EnergyPlus run does not block other requests
        http.start();
        System.out.println("Running with " + threads + " parallel EnergyPlus workers.");
        System.out.println("Open http://localhost:" + port + " in your browser.");
    }

    static void fail(String msg) { System.err.println("\nSETUP PROBLEM: " + msg + "\n"); System.exit(1); }

    // ---------- HTTP handlers ----------
    static void handleStatic(HttpExchange ex) throws IOException {
        Path p = Path.of("web", "index.html");
        if (!ex.getRequestURI().getPath().equals("/") || !Files.exists(p)) { send(ex, 404, "text/plain", "Not found"); return; }
        send(ex, 200, "text/html; charset=utf-8", Files.readString(p));
    }

    static void handleSimulate(HttpExchange ex) throws IOException {
        // The browser asks first ("may I send JSON?") before a fetch with Content-Type: application/json.
        if (ex.getRequestMethod().equals("OPTIONS")) {
            ex.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
            ex.getResponseHeaders().set("Access-Control-Allow-Methods", "POST, OPTIONS");
            ex.getResponseHeaders().set("Access-Control-Allow-Headers", "Content-Type");
            ex.sendResponseHeaders(204, -1);
            ex.close();
            return;
        }
        if (!ex.getRequestMethod().equals("POST")) { send(ex, 405, "text/plain", "POST only"); return; }
        try {
            String raw = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            String type = String.valueOf(ex.getRequestHeaders().getFirst("Content-Type"));
            Map<String, String> f = type.contains("json") ? parseJson(raw) : parseForm(raw);
            double gridEf = Double.parseDouble(f.getOrDefault("gridEf", FACTORS.getProperty("grid.kg_per_kwh")));
            double gasEf = Double.parseDouble(f.getOrDefault("gasEf", FACTORS.getProperty("gas.kg_per_kwh")));
            if (gridEf < 0 || gasEf < 0) throw new IllegalArgumentException("Emission factors cannot be negative.");

            // The options the user ticked, per variable (in the fixed order of VARS).
            Map<String, List<Opt>> sel = new LinkedHashMap<>();
            long combos = 1;
            for (Var v : VARS) {
                List<Opt> list = new ArrayList<>();
                for (String key : csv(f.get("sel_" + v.id()))) {
                    Opt o = OPTS.get(v.id()).get(key);
                    if (o == null) throw new IllegalArgumentException("Unknown option for " + v.title() + ": " + key);
                    list.add(o);
                }
                if (list.isEmpty() && OPTS.get(v.id()).size() == 1) list.addAll(OPTS.get(v.id()).values()); // only one choice (building type)
                if (list.isEmpty()) throw new IllegalArgumentException("Pick at least one option for: " + v.title());
                sel.put(v.id(), list);
                combos *= list.size();
            }
            int sims = 1;
            for (String id : ENVELOPE_VARS) sims *= sel.get(id).size();
            if (combos > MAX_COMBOS) throw new IllegalArgumentException("Too many combinations (" + combos + "). Max " + MAX_COMBOS + " for this prototype - untick some options.");
            if (sims > MAX_SIMS) throw new IllegalArgumentException("Too many EnergyPlus runs (" + sims + "). Max " + MAX_SIMS + " for this prototype - untick some building, ceiling, window, airtightness or wall options.");

            Batch b = new Batch();
            b.id = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss")) + "-" + (int) (Math.random() * 900 + 100);
            b.createdAt = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"));
            String nm = f.getOrDefault("name", "").isBlank() ? "Project " + b.createdAt : f.get("name");
            b.nameJson = esc(nm);
            b.totalSims = sims;
            batches.put(b.id, b);
            // Wait here until every EnergyPlus run is finished, so the answer means "your results are ready".
            runBatch(b, sel, gridEf, gasEf, nm, (int) combos);
            send(ex, 200, "application/json", "{\"batchId\":\"" + b.id + "\",\"totalSims\":" + sims + ",\"combinations\":" + combos + "}");
        } catch (Exception e) {
            send(ex, 400, "application/json", "{\"error\":\"" + esc(String.valueOf(e.getMessage())) + "\"}");
        }
    }

    static void handleBatch(HttpExchange ex) throws IOException {
        String id = queryParam(ex, "id");
        Batch b = batches.get(id);
        if (b == null) { send(ex, 404, "application/json", "{\"error\":\"not found\"}"); return; }
        if (b.finalJson != null) { send(ex, 200, "application/json", b.finalJson); return; }
        send(ex, 200, "application/json", "{\"batchId\":\"" + b.id + "\",\"status\":\"RUNNING\",\"done\":" + b.simsDone.get()
                + ",\"total\":" + b.totalSims + ",\"results\":[]}");
    }

    /** Report Exporter: serves the text or CSV file that was written when the project finished. */
    static void handleExport(HttpExchange ex) throws IOException {
        String id = queryParam(ex, "id"), fmt = queryParam(ex, "format");
        Batch b = batches.get(id);
        if (b == null || b.finalJson == null || !(fmt.equals("csv") || fmt.equals("txt"))) { send(ex, 404, "text/plain", "Not found"); return; }
        Path p = DATA.resolve("batches").resolve(id + "." + fmt);
        if (!Files.isRegularFile(p)) { send(ex, 404, "text/plain", "Export file missing"); return; }
        ex.getResponseHeaders().set("Content-Disposition", "attachment; filename=\"simulation-" + id + "." + fmt + "\"");
        send(ex, 200, fmt.equals("csv") ? "text/csv; charset=utf-8" : "text/plain; charset=utf-8", Files.readString(p));
    }

    static String queryParam(HttpExchange ex, String name) {
        String q = ex.getRequestURI().getRawQuery();
        if (q == null) return "";
        for (String kv : q.split("&")) {
            int i = kv.indexOf('=');
            if (i > 0 && kv.substring(0, i).equals(name)) return URLDecoder.decode(kv.substring(i + 1), StandardCharsets.UTF_8);
        }
        return "";
    }

    // ---------- Batch execution ----------
    static final List<String> ENVELOPE_VARS = List.of("building_type", "ceiling", "shgc", "uvalue", "airtightness", "wall");

    /** One finished combination. labels[] follows the order of VARS. */
    record Row(String[] labels, String error, double heatDemand, double coolDemand, double dhwDemand,
               double energy, double gas, double elec, double eui, double hdi, double co2, double co2m2) {}

    static void runBatch(Batch b, Map<String, List<Opt>> sel, double gridEf, double gasEf, String name, int combos) {
        // 1) One EnergyPlus run for every distinct (building type x ceiling x SHGC x U x airtightness x wall).
        Map<String, Future<Load>> futures = new LinkedHashMap<>();
        int n = 0;
        for (Opt bt : sel.get("building_type")) for (Opt ce : sel.get("ceiling")) for (Opt sh : sel.get("shgc"))
        for (Opt u : sel.get("uvalue")) for (Opt ac : sel.get("airtightness")) for (Opt wa : sel.get("wall")) {
            final int idx = ++n;
            futures.put(envKey(bt, ce, sh, u, ac, wa), pool.submit(() -> simulate(b, idx, bt, ce, sh, u, ac, wa)));
        }
        // 2) Every combination = one EnergyPlus result + heating, ventilation, DWHR and hot-water choices.
        List<Row> rows = new ArrayList<>();
        for (Opt bt : sel.get("building_type")) for (Opt ce : sel.get("ceiling")) for (Opt sh : sel.get("shgc"))
        for (Opt u : sel.get("uvalue")) for (Opt dw : sel.get("dwhr")) for (Opt he : sel.get("heating"))
        for (Opt ve : sel.get("ventilation")) for (Opt ac : sel.get("airtightness")) for (Opt wa : sel.get("wall"))
        for (Opt dh : sel.get("dhw")) {
            Load load;
            try { load = futures.get(envKey(bt, ce, sh, u, ac, wa)).get(); } catch (Exception e) { load = new Load(0, 0, String.valueOf(e.getMessage())); }
            String[] labels = {bt.label(), ce.label(), sh.label(), u.label(), dw.label(), he.label(), ve.label(), ac.label(), wa.label(), dh.label()};
            rows.add(calculate(labels, load, bt, dw, he, ve, dh, gridEf, gasEf));
        }
        // 3) Flag the best options.
        Row bestCarbon = null, bestEnergy = null;
        for (Row r : rows) {
            if (r.error() != null) continue;
            if (bestCarbon == null || r.co2() < bestCarbon.co2()) bestCarbon = r;
            if (bestEnergy == null || r.energy() < bestEnergy.energy()) bestEnergy = r;
        }
        // 4) Save: JSON for the screen, plus the text and CSV exports.
        StringBuilder body = new StringBuilder();
        for (int i = 0; i < rows.size(); i++) {
            Row r = rows.get(i);
            if (i > 0) body.append(",");
            body.append("{");
            for (int k = 0; k < VARS.size(); k++) body.append("\"").append(VARS.get(k).id()).append("\":\"").append(esc(r.labels()[k])).append("\",");
            if (r.error() != null) { body.append("\"error\":\"").append(esc(r.error())).append("\"}"); continue; }
            body.append(String.format(Locale.ROOT,
                "\"heatingDemandKwh\":%.0f,\"coolingDemandKwh\":%.0f,\"dhwDemandKwh\":%.0f,\"energyKwh\":%.0f,\"gasKwh\":%.0f,\"elecKwh\":%.0f,"
                + "\"eui\":%.1f,\"hdi\":%.1f,\"co2Kg\":%.0f,\"co2PerM2\":%.1f,\"bestCarbon\":%b,\"bestEnergy\":%b}",
                r.heatDemand(), r.coolDemand(), r.dhwDemand(), r.energy(), r.gas(), r.elec(), r.eui(), r.hdi(), r.co2(), r.co2m2(), r == bestCarbon, r == bestEnergy));
        }
        String json = String.format(Locale.ROOT,
            "{\"batchId\":\"%s\",\"name\":\"%s\",\"createdAt\":\"%s\",\"status\":\"DONE\",\"done\":%d,\"total\":%d,"
            + "\"params\":{\"gridEf\":%.3f,\"gasEf\":%.3f,\"combinations\":%d},\"results\":[%s]}",
            b.id, b.nameJson, b.createdAt, b.totalSims, b.totalSims, gridEf, gasEf, combos, body);
        try {
            Files.writeString(DATA.resolve("batches").resolve(b.id + ".csv"), exportCsv(rows));
            Files.writeString(DATA.resolve("batches").resolve(b.id + ".txt"), exportText(name, b, rows, bestCarbon, bestEnergy, gridEf, gasEf));
            Files.writeString(DATA.resolve("batches").resolve(b.id + ".json"), json);
        } catch (IOException e) { System.err.println("Could not save project " + b.id + ": " + e.getMessage()); }
        b.finalJson = json;
    }

    static String envKey(Opt... o) { StringBuilder s = new StringBuilder(); for (Opt x : o) s.append(x.key()).append('|'); return s.toString(); }

    /** Energy and carbon for one combination, given the EnergyPlus heating and cooling demand of its building. */
    static Row calculate(String[] labels, Load load, Opt building, Opt dwhr, Opt heating, Opt vent, Opt dhw, double gridEf, double gasEf) {
        if (load.error() != null) return new Row(labels, load.error(), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
        double area = building.value();

        // Ventilation: heat needed to warm the fresh air (after heat recovery) + fan electricity.
        double flowM3h = vent.value2() > 0 ? VENT_ACH * area * STOREY_HEIGHT_M : 0;   // volume = total floor area x 2.7 m
        double ventHeatKwh = flowM3h * AIR_WH_PER_M3K * HEATING_DEGREE_HOURS * (1 - vent.value()) / 1000.0;
        double ventFanKwh = flowM3h / 3.6 * VENT_FAN_W_PER_LS * 8760 / 1000.0;

        // Space heating and cooling.
        double heatDemand = load.heatKwh() + ventHeatKwh;                 // what the heating system must deliver (HDI uses this)
        double heatInput = heatDemand / heating.value();                  // furnace efficiency or heat pump COP
        double coolInput = heating.value2() > 0 ? load.coolKwh() / heating.value2() : 0;   // only heat pumps cool

        // Domestic hot water: litres/day x 4.186 kJ/(kg.K) x temperature rise; DWHR cuts the heat by effectiveness x share.
        double dhwDemand = DHW_LITRES * 365 * 4.186 * (DHW_SET_C - DHW_INLET_C) / 3600.0 * (1 - dwhr.value() * DWHR_SHARE);
        double dhwInput = dhwDemand / dhw.value();

        boolean heatGas = heating.fuel().equals("GAS"), dhwGas = dhw.fuel().equals("GAS");
        double gas = (heatGas ? heatInput : 0) + (dhwGas ? dhwInput : 0);
        double elec = (heatGas ? 0 : heatInput) + coolInput + ventFanKwh + (dhwGas ? 0 : dhwInput);
        double energy = gas + elec;
        double co2 = gas * gasEf + elec * gridEf;
        return new Row(labels, null, heatDemand, load.coolKwh(), dhwDemand, energy, gas, elec, energy / area, heatDemand / area, co2, co2 / area);
    }

    // ---------- One EnergyPlus run ----------
    static Load simulate(Batch b, int idx, Opt bt, Opt ceiling, Opt shgc, Opt u, Opt ach, Opt wall) {
        try {
            Path dir = DATA.resolve("runs").resolve(b.id).resolve("run" + idx);
            Files.createDirectories(dir);
            Files.writeString(dir.resolve("model.idf"), buildIdf(bt, ceiling.value(), wall.value(), u.value(), shgc.value(), ach.value()));

            ProcessBuilder pb = new ProcessBuilder(cfg.getProperty("energyplus.path").trim(),
                    "-w", Path.of(cfg.getProperty("weather.file").trim()).toAbsolutePath().toString(),
                    "-d", dir.toAbsolutePath().toString(), "-x", "-r", dir.resolve("model.idf").toAbsolutePath().toString());
            pb.directory(dir.toFile());   // each run gets its own working dir (EnergyPlus makes temp files there)
            pb.redirectErrorStream(true).redirectOutput(dir.resolve("run.log").toFile());
            Process p = pb.start();
            if (!p.waitFor(10, TimeUnit.MINUTES)) { p.destroyForcibly(); return new Load(0, 0, "EnergyPlus timed out"); }
            if (p.exitValue() != 0) return new Load(0, 0, "EnergyPlus failed: " + firstSevere(dir));
            return parseCsv(dir.resolve("eplusout.csv"));
        } catch (Exception e) {
            return new Load(0, 0, e.getClass().getSimpleName() + ": " + e.getMessage());
        } finally {
            b.simsDone.incrementAndGet();
        }
    }

    static Load parseCsv(Path csv) throws IOException {
        if (!Files.exists(csv)) return new Load(0, 0, "No eplusout.csv produced");
        List<String> lines = Files.readAllLines(csv);
        String[] head = lines.get(0).split(",");
        List<Integer> heatCols = new ArrayList<>(), coolCols = new ArrayList<>();
        for (int i = 0; i < head.length; i++) {
            if (head[i].contains("Total Heating Energy")) heatCols.add(i);
            if (head[i].contains("Total Cooling Energy")) coolCols.add(i);
        }
        if (heatCols.isEmpty() || coolCols.isEmpty()) return new Load(0, 0, "Heating/cooling columns not found in eplusout.csv");
        double heat = 0, cool = 0;
        for (int r = 1; r < lines.size(); r++) {
            String[] c = lines.get(r).split(",");
            for (int i : heatCols) if (i < c.length && !c[i].isBlank()) heat += Double.parseDouble(c[i].trim());
            for (int i : coolCols) if (i < c.length && !c[i].isBlank()) cool += Double.parseDouble(c[i].trim());
        }
        return new Load(heat * J_TO_KWH, cool * J_TO_KWH, null);
    }

    static String firstSevere(Path dir) {
        try (Stream<String> s = Files.lines(dir.resolve("eplusout.err"))) {
            return s.filter(l -> l.contains("** Severe") || l.contains("**  Fatal")).limit(2).reduce((a, c) -> a + " | " + c).orElse("see run.log");
        } catch (Exception e) { return "see run.log in " + dir; }
    }

    // ---------- Weather file: heating degree-hours (used for the ventilation load) ----------
    /** Sum of (base - dry-bulb) over every hour below the base temperature. EPW: 8 header lines, then hourly rows; dry-bulb is field 7. */
    static double readHeatingDegreeHours(Path epw, double baseC) throws IOException {
        double sum = 0;
        List<String> lines = Files.readAllLines(epw, StandardCharsets.ISO_8859_1);
        for (int i = 8; i < lines.size(); i++) {
            String[] c = lines.get(i).split(",");
            if (c.length < 7) continue;
            double t = Double.parseDouble(c[6].trim());
            if (t < baseC) sum += baseC - t;
        }
        if (sum <= 0) throw new IOException("No hourly data found in weather file: " + epw);
        return sum;
    }

    // ---------- IDF generation ----------
    static String buildIdf(Opt building, double ceilingR, double wallR, double windowU, double shgc, double ach50) throws IOException {
        double area = building.value();
        double storeys = Math.max(1, building.value2());
        double footprint = area / storeys;                   // a 2-storey house has half its floor area on the ground
        double L = Math.sqrt(footprint * 1.5), W = footprint / L, H = STOREY_HEIGHT_M * storeys;
        double[][][] walls = {
            {{0, 0, H}, {0, 0, 0}, {L, 0, 0}, {L, 0, H}},
            {{L, 0, H}, {L, 0, 0}, {L, W, 0}, {L, W, H}},
            {{L, W, H}, {L, W, 0}, {0, W, 0}, {0, W, H}},
            {{0, W, H}, {0, W, 0}, {0, 0, 0}, {0, 0, H}}};
        String[] names = {"South", "East", "North", "West"};
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < 4; i++) {
            s.append(surface("Wall_" + names[i], "Wall", "ExtWall", "Outdoors", "SunExposed", "WindExposed", 0.5, walls[i]));
            s.append(window("Win_" + names[i], "Wall_" + names[i], walls[i], Math.sqrt(WWR)));
        }
        s.append(surface("Floor", "Floor", "ExtFloor", "Adiabatic", "NoSun", "NoWind", 1.0,
                new double[][]{{L, 0, 0}, {0, 0, 0}, {0, W, 0}, {L, W, 0}}));
        s.append(surface("Roof", "Roof", "ExtRoof", "Outdoors", "SunExposed", "WindExposed", 0,
                new double[][]{{0, W, H}, {0, 0, H}, {L, 0, H}, {L, W, H}}));

        return Files.readString(Path.of("model_template.idf"))
                .replace("{{EP_VERSION}}", cfg.getProperty("energyplus.version", "26.1").trim())
                .replace("{{WALL_RSI}}", f(wallR * R_TO_RSI))
                .replace("{{ROOF_RSI}}", f(ceilingR * R_TO_RSI))
                .replace("{{WINDOW_U}}", f(windowU)).replace("{{WINDOW_SHGC}}", f(shgc))
                .replace("{{ACH}}", f(ach50 / N_FACTOR)).replace("{{INTERNAL_GAIN_W}}", f(INTERNAL_GAIN_W))
                .replace("{{HEAT_SETPOINT}}", f(HEAT_SETPOINT_C)).replace("{{COOL_SETPOINT}}", f(COOL_SETPOINT_C))
                .replace("{{SURFACES}}", s.toString());
    }

    static String surface(String name, String type, String cons, String bc, String sun, String wind, double vf, double[][] v) {
        StringBuilder s = new StringBuilder("  BuildingSurface:Detailed,\n    " + name + ", " + type + ", " + cons + ", MainZone, , " + bc
                + ", , " + sun + ", " + wind + ", " + f(vf) + ", 4,\n");
        for (int i = 0; i < 4; i++) s.append("    ").append(pt(v[i])).append(i < 3 ? ",\n" : ";\n\n");
        return s.toString();
    }

    /** Window centred on a wall. wall = {upper-left, lower-left, lower-right, upper-right}; scale = sqrt(window/wall area ratio). */
    static String window(String name, String wallName, double[][] w, double scale) {
        double u0 = (1 - scale) / 2, u1 = (1 + scale) / 2, v0 = u0, v1 = u1;
        double[][] p = {at(w, u0, v0), at(w, u0, v1), at(w, u1, v1), at(w, u1, v0)};
        StringBuilder s = new StringBuilder("  FenestrationSurface:Detailed,\n    " + name + ", Window, WindowConstruction, " + wallName
                + ", , 0.5, , 1.0, 4,\n");
        for (int i = 0; i < 4; i++) s.append("    ").append(pt(p[i])).append(i < 3 ? ",\n" : ";\n\n");
        return s.toString();
    }

    static double[] at(double[][] w, double u, double v) {   // u along top edge (UL->UR), v down (UL->LL)
        double[] r = new double[3];
        for (int i = 0; i < 3; i++) r[i] = w[0][i] + u * (w[3][i] - w[0][i]) + v * (w[1][i] - w[0][i]);
        return r;
    }

    static String pt(double[] p) { return f(p[0]) + ", " + f(p[1]) + ", " + f(p[2]); }
    static String f(double d) { return String.format(Locale.ROOT, "%.4f", d); }

    // ---------- Report Exporter (text and CSV) ----------
    static String exportCsv(List<Row> rows) {
        StringBuilder s = new StringBuilder();
        for (Var v : VARS) s.append(cell(v.title())).append(',');
        s.append("Heating demand (kWh/yr),Cooling demand (kWh/yr),Hot water demand (kWh/yr),Gas (kWh/yr),Electricity (kWh/yr),Energy use (kWh/yr),EUI (kWh/m2/yr),HDI (kWh/m2/yr),CO2e (kg/yr),CO2e (kg/m2/yr),Error\n");
        for (Row r : sortedByCarbon(rows)) {
            for (String l : r.labels()) s.append(cell(l)).append(',');
            s.append(String.format(Locale.ROOT, "%.0f,%.0f,%.0f,%.0f,%.0f,%.0f,%.1f,%.1f,%.0f,%.1f,%s%n",
                r.heatDemand(), r.coolDemand(), r.dhwDemand(), r.gas(), r.elec(), r.energy(), r.eui(), r.hdi(), r.co2(), r.co2m2(), r.error() == null ? "" : cell(r.error())));
        }
        return s.toString();
    }

    static String exportText(String name, Batch b, List<Row> rows, Row bestCarbon, Row bestEnergy, double gridEf, double gasEf) {
        StringBuilder s = new StringBuilder();
        s.append("BUILDING SIMULATION - PROJECT REPORT\n====================================\n");
        s.append("Project:       ").append(name).append('\n');
        s.append("Created:       ").append(b.createdAt).append('\n');
        s.append("Location:      Calgary (weather file: ").append(Path.of(cfg.getProperty("weather.file").trim()).getFileName()).append(")\n");
        s.append("Combinations:  ").append(rows.size()).append("  (").append(b.totalSims).append(" EnergyPlus runs)\n");
        s.append(String.format(Locale.ROOT, "Emission factors: grid %.3f kg CO2e/kWh, natural gas %.3f kg CO2e/kWh%n%n", gridEf, gasEf));
        s.append("BEST OPTIONS\n");
        s.append("Lowest carbon:     ").append(bestCarbon == null ? "none" : describe(bestCarbon)).append('\n');
        s.append("Lowest energy use: ").append(bestEnergy == null ? "none" : describe(bestEnergy)).append("\n\n");
        s.append("ALL COMBINATIONS (lowest carbon first)\n");
        s.append("HDI = heating demand per m2; EUI = energy used per m2 (heating, cooling, ventilation fans, hot water).\n\n");
        int n = 0;
        for (Row r : sortedByCarbon(rows)) {
            s.append(String.format(Locale.ROOT, "%d. %s%n", ++n, String.join(" | ", r.labels())));
            s.append(r.error() != null ? "   ERROR: " + r.error() + "\n"
                : String.format(Locale.ROOT, "   HDI %.1f kWh/m2 | EUI %.1f kWh/m2 | Energy %.0f kWh/yr | CO2e %.0f kg/yr%n", r.hdi(), r.eui(), r.energy(), r.co2()));
        }
        return s.toString();
    }

    static String describe(Row r) {
        return String.join(" | ", r.labels()) + String.format(Locale.ROOT, "  ->  EUI %.1f kWh/m2, CO2e %.0f kg/yr", r.eui(), r.co2());
    }

    static List<Row> sortedByCarbon(List<Row> rows) {
        List<Row> out = new ArrayList<>(rows);
        out.sort(Comparator.comparing((Row r) -> r.error() != null).thenComparingDouble(Row::co2));
        return out;
    }

    static String cell(String s) { return (s.contains(",") || s.contains("\"") || s.contains("\n")) ? "\"" + s.replace("\"", "\"\"") + "\"" : s; }

    // ---------- Saved history ----------
    static void loadSavedBatches() throws IOException {
        Pattern nameP = Pattern.compile("\"name\":\"((?:[^\"\\\\]|\\\\.)*)\""), createdP = Pattern.compile("\"createdAt\":\"([^\"]*)\""),
                totalP = Pattern.compile("\"total\":(\\d+)");
        try (Stream<Path> files = Files.list(DATA.resolve("batches"))) {
            for (Path p : (Iterable<Path>) files.filter(x -> x.toString().endsWith(".json"))::iterator) {
                String json = Files.readString(p);
                Batch b = new Batch();
                b.id = p.getFileName().toString().replace(".json", "");
                Matcher m = nameP.matcher(json); b.nameJson = m.find() ? m.group(1) : b.id;
                m = createdP.matcher(json); b.createdAt = m.find() ? m.group(1) : "";
                m = totalP.matcher(json); b.totalSims = m.find() ? Integer.parseInt(m.group(1)) : 0;
                b.finalJson = json;
                batches.put(b.id, b);
            }
        }
    }

    static String batchListJson() {
        List<Batch> list = new ArrayList<>(batches.values());
        list.sort((a, c) -> c.id.compareTo(a.id));
        StringBuilder s = new StringBuilder("[");
        for (int i = 0; i < list.size(); i++) {
            Batch b = list.get(i);
            if (i > 0) s.append(",");
            s.append("{\"batchId\":\"").append(b.id).append("\",\"name\":\"").append(b.nameJson).append("\",\"createdAt\":\"")
             .append(b.createdAt).append("\",\"status\":\"").append(b.finalJson == null ? "RUNNING" : "DONE").append("\"}");
        }
        return s.append("]").toString();
    }

    static String optionsJson() {
        StringBuilder s = new StringBuilder("{\"variables\":[");
        for (int i = 0; i < VARS.size(); i++) {
            Var v = VARS.get(i);
            if (i > 0) s.append(",");
            s.append("{\"id\":\"").append(v.id()).append("\",\"title\":\"").append(esc(v.title())).append("\",\"envelope\":")
             .append(ENVELOPE_VARS.contains(v.id())).append(",\"options\":[");
            s.append(String.join(",", OPTS.get(v.id()).values().stream().map(o ->
                "{\"key\":\"" + esc(o.key()) + "\",\"label\":\"" + esc(o.label()) + "\",\"source\":\"" + esc(o.source()) + "\"}").toList()));
            s.append("]}");
        }
        s.append("],\"limits\":{\"maxSims\":").append(MAX_SIMS).append(",\"maxCombos\":").append(MAX_COMBOS).append("},\"factors\":{");
        s.append("\"gridEf\":").append(FACTORS.getProperty("grid.kg_per_kwh")).append(",\"gridSource\":\"").append(esc(FACTORS.getProperty("grid.source", ""))).append("\",");
        s.append("\"gasEf\":").append(FACTORS.getProperty("gas.kg_per_kwh")).append(",\"gasSource\":\"").append(esc(FACTORS.getProperty("gas.source", ""))).append("\"");
        return s.append("}}").toString();
    }

    // ---------- Load options from the options/ folder ----------
    static double num(String key) {
        String v = FACTORS.getProperty(key);
        if (v == null) throw new IllegalStateException("Missing value in options/factors.properties: " + key);
        return Double.parseDouble(v.strip());
    }

    static void loadOptions() throws IOException {
        Path dir = Path.of("options");
        Path csv = dir.resolve("design_options.csv");
        if (!Files.isRegularFile(csv)) throw new IOException("Missing options file: " + csv.toAbsolutePath());
        for (Var v : VARS) OPTS.put(v.id(), new LinkedHashMap<>());
        for (String line : Files.readAllLines(csv, StandardCharsets.UTF_8)) {
            line = line.strip();
            if (line.isEmpty() || line.startsWith("#") || line.startsWith("variable,")) continue;
            String[] c = line.split(",", 7);                       // last column (source) may itself contain commas
            if (c.length < 7) throw new IOException("design_options.csv: expected 7 columns in line: " + line);
            for (int i = 0; i < c.length; i++) c[i] = c[i].strip();
            if (!OPTS.containsKey(c[0])) throw new IOException("design_options.csv: unknown variable '" + c[0] + "'");
            OPTS.get(c[0]).put(c[1], new Opt(c[0], c[1], c[2], c[3].isEmpty() ? 0 : Double.parseDouble(c[3]),
                    c[4].isEmpty() ? 0 : Double.parseDouble(c[4]), c[5], c[6]));
        }
        for (Var v : VARS) if (OPTS.get(v.id()).isEmpty()) throw new IOException("design_options.csv has no options for " + v.id());
        for (Opt o : OPTS.get("heating").values()) if (o.value() <= 0 || !(o.fuel().equals("GAS") || o.fuel().equals("ELECTRIC"))) throw new IOException("Bad heating option: " + o.key());
        for (Opt o : OPTS.get("dhw").values()) if (o.value() <= 0 || !(o.fuel().equals("GAS") || o.fuel().equals("ELECTRIC"))) throw new IOException("Bad hot water option: " + o.key());

        try (var in = Files.newBufferedReader(dir.resolve("factors.properties"), StandardCharsets.UTF_8)) { FACTORS.load(in); }
        STOREY_HEIGHT_M = num("storey.height_m");   WWR = num("window.wwr");
        HEAT_SETPOINT_C = num("setpoint.heat_c");   COOL_SETPOINT_C = num("setpoint.cool_c");
        INTERNAL_GAIN_W = num("internal.gain_w");   N_FACTOR = num("infiltration.n_factor");
        VENT_ACH = num("vent.ach");  VENT_BASE_C = num("vent.base_c");  VENT_FAN_W_PER_LS = num("vent.fan_w_per_ls");  AIR_WH_PER_M3K = num("air.wh_per_m3k");
        DHW_LITRES = num("dhw.litres_per_day");  DHW_INLET_C = num("dhw.inlet_c");  DHW_SET_C = num("dhw.setpoint_c");  DWHR_SHARE = num("dwhr.share");
        num("grid.kg_per_kwh"); num("gas.kg_per_kwh");
        int total = 0; for (var m : OPTS.values()) total += m.size();
        System.out.println("Loaded " + total + " design options for " + VARS.size() + " variables (location: Calgary).");
    }

    // ---------- small helpers ----------
    static List<String> csv(String s) {
        List<String> out = new ArrayList<>();
        if (s != null) for (String x : s.split(",")) if (!x.isBlank()) out.add(x.trim());
        return out;
    }

    /**
     * Reads the JSON the Next.js Run button sends:
     * {"name":"Calgary insulation study","choices":[{"part":"ceiling","options":["CEIL_R40","CEIL_R60"]}, ...]}
     * into the same map parseForm makes: name -> ..., sel_ceiling -> "CEIL_R40,CEIL_R60".
     */
    static Map<String, String> parseJson(String body) {
        Map<String, String> m = new HashMap<>();
        Matcher name = Pattern.compile("\"name\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"").matcher(body);
        if (name.find()) m.put("name", name.group(1));
        Matcher choice = Pattern.compile("\"part\"\\s*:\\s*\"(\\w+)\"\\s*,\\s*\"options\"\\s*:\\s*\\[([^\\]]*)\\]").matcher(body);
        while (choice.find()) {
            List<String> keys = new ArrayList<>();
            Matcher key = Pattern.compile("\"([^\"]*)\"").matcher(choice.group(2));
            while (key.find()) keys.add(key.group(1));
            m.put("sel_" + choice.group(1), String.join(",", keys));
        }
        return m;
    }

    static Map<String, String> parseForm(String body) {
        Map<String, String> m = new HashMap<>();
        for (String kv : body.split("&")) {
            int i = kv.indexOf('=');
            if (i > 0) m.put(URLDecoder.decode(kv.substring(0, i), StandardCharsets.UTF_8), URLDecoder.decode(kv.substring(i + 1), StandardCharsets.UTF_8));
        }
        return m;
    }

    static String esc(String s) { return s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").replace("\r", " "); }

    static void send(HttpExchange ex, int code, String type, String body) throws IOException {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", type);
        ex.getResponseHeaders().set("Access-Control-Allow-Origin", "*"); // lets the Next.js front end on localhost:3000 read the answers (prototype only)
        ex.sendResponseHeaders(code, b.length);
        try (OutputStream os = ex.getResponseBody()) { os.write(b); }
    }
}