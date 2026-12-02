// The 9 design parts. They must stay in the same order as options/design_options.csv on the Java server.
// env: true = this part changes the building, so each choice needs its own EnergyPlus run.
// pick: the positions (0, 1, 2 ...) that start ticked.
// server and key: the names the Java server uses for the part and for each option (bsim/options/design_options.csv).

export interface DesignOption {
  key: string;
  name: string;
  short: string;
  desc: string;
}

export interface DesignGroup {
  key: string;
  server: string;
  tab: string;
  title: string;
  q: string;
  env: boolean;
  pick: number[];
  options: DesignOption[];
}

// For each group, the positions of the ticked options. Arrays, not Sets: we copy them with the spread operator.
export type Selections = Record<string, number[]>;

export const GROUPS: DesignGroup[] = [
  {
    key: "ceiling",
    server: "ceiling",
    tab: "Ceiling",
    title: "Ceiling insulation",
    q: "How well insulated is the roof space?",
    env: true,
    pick: [0, 2],
    options: [
      {
        key: "CEIL_R40",
        name: "R-40",
        short: "R-40",
        desc: "Effective ceiling R-value 40",
      },
      {
        key: "CEIL_R50",
        name: "R-50",
        short: "R-50",
        desc: "Effective ceiling R-value 50",
      },
      {
        key: "CEIL_R60",
        name: "R-60",
        short: "R-60",
        desc: "Effective ceiling R-value 60",
      },
    ],
  },
  {
    key: "shgc",
    server: "shgc",
    tab: "Solar gain",
    title: "Window solar heat gain",
    q: "How much sun comes through the glass?",
    env: true,
    pick: [0],
    options: [
      {
        key: "SHGC_0251",
        name: "0.251",
        short: "0.251",
        desc: "SHGC 0.251. Lets in the least sun of the three.",
      },
      { key: "SHGC_0483", name: "0.483", short: "0.483", desc: "SHGC 0.483" },
      {
        key: "SHGC_0492",
        name: "0.492",
        short: "0.492",
        desc: "SHGC 0.492. Lets in the most sun of the three.",
      },
    ],
  },
  {
    key: "u",
    server: "uvalue",
    tab: "U-value",
    title: "Window U-value",
    q: "How well do the windows hold heat in?",
    env: true,
    pick: [0, 2],
    options: [
      {
        key: "U_108",
        name: "1.08",
        short: "1.08",
        desc: "U-value 1.08. Best insulating of the three.",
      },
      { key: "U_165", name: "1.65", short: "1.65", desc: "U-value 1.65" },
      {
        key: "U_182",
        name: "1.82",
        short: "1.82",
        desc: "U-value 1.82. Least insulating of the three.",
      },
    ],
  },
  {
    key: "dwhr",
    server: "dwhr",
    tab: "DWHR",
    title: "Drain water heat recovery",
    q: "Is heat taken back from water going down the drain?",
    env: false,
    pick: [0, 2],
    options: [
      {
        key: "DWHR_NONE",
        name: "None",
        short: "None",
        desc: "No drain water heat recovery",
      },
      {
        key: "DWHR_30",
        name: "30%",
        short: "30%",
        desc: "Recovers heat at 30% efficiency",
      },
      {
        key: "DWHR_55",
        name: "55%",
        short: "55%",
        desc: "Recovers heat at 55% efficiency",
      },
    ],
  },
  {
    key: "heat",
    server: "heating",
    tab: "Heating",
    title: "Heating and cooling",
    q: "What heats the house?",
    env: false,
    pick: [0, 1],
    options: [
      {
        key: "GSHP",
        name: "Ground-source heat pump",
        short: "GSHP",
        desc: "Electricity · ground-source heat pump · rated efficiency 4.7",
      },
      {
        key: "GAS_CONDENSING",
        name: "Condensing gas furnace",
        short: "Gas furnace",
        desc: "Natural gas · efficiency 92%",
      },
      {
        key: "ASHP",
        name: "Air-source heat pump",
        short: "ASHP",
        desc: "Electricity · air-source heat pump · rated efficiency 3.66",
      },
    ],
  },
  {
    key: "vent",
    server: "ventilation",
    tab: "Ventilation",
    title: "Ventilation",
    q: "How does fresh air get in?",
    env: false,
    pick: [0, 2],
    options: [
      {
        key: "VENT_NONE",
        name: "No ventilation system",
        short: "None",
        desc: "No mechanical ventilation",
      },
      {
        key: "VENT_FANS_SRE0",
        name: "Vent fans",
        short: "Vent fans",
        desc: "Fresh air with no heat recovery",
      },
      {
        key: "HRV_SRE70",
        name: "HRV",
        short: "HRV",
        desc: "Heat recovery ventilator, 70% recovery",
      },
    ],
  },
  {
    key: "air",
    server: "airtightness",
    tab: "Airtight",
    title: "Airtightness",
    q: "How leaky is the building shell?",
    env: true,
    pick: [0],
    options: ["0.6", "1.0", "1.5", "2.5", "3.5"].map((v, i) => ({
      key: "ACH_" + v.replace(".", "_"),
      name: v,
      short: v,
      desc:
        `${v} air changes per hour at 50 Pa` +
        (i === 0 ? ". Tightest." : i === 4 ? ". Leakiest." : ""),
    })),
  },
  {
    key: "wall",
    server: "wall",
    tab: "Walls",
    title: "Wall insulation",
    q: "How well insulated are the above-ground walls?",
    env: true,
    pick: [0, 4],
    options: ["R-20", "R-25", "R-30", "R-33", "R-40"].map((v) => ({
      key: "WALL_" + v.replace("-", ""),
      name: v,
      short: v,
      desc: `Effective wall R-value ${v.slice(2)}`,
    })),
  },
  {
    key: "dhw",
    server: "dhw",
    tab: "Hot Water",
    title: "Hot water system",
    q: "How is the household water heated?",
    env: false,
    pick: [0, 2],
    options: [
      {
        key: "DHW_GAS_TANK",
        name: "Natural gas conventional tank",
        short: "Gas tank",
        desc: "Natural gas · conventional tank",
      },
      {
        key: "DHW_GAS_INST",
        name: "Gas instantaneous",
        short: "Gas inst.",
        desc: "Natural gas · efficiency 95%",
      },
      {
        key: "DHW_ELEC_HP",
        name: "Electric heat pump",
        short: "Heat pump",
        desc: "Electricity · efficiency 2.30",
      },
      {
        key: "DHW_ELEC_TANKLESS",
        name: "Electric tankless",
        short: "Tankless",
        desc: "Electricity · efficiency 94%",
      },
    ],
  },
];

export const MAX_COMBINATIONS = 5000;
export const MAX_RUNS = 48;
