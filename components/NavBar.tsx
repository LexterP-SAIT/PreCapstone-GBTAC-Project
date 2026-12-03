import Link from "next/link";

const Navbar = () => {
  return (
    <header className="bg-white border-b border-slate-200">
      <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
        <h1 className="text-lg font-bold text-slate-900">
          Building Simulation
        </h1>
        <div className="flex items-center gap-2">
          <Link
            href="/history"
            className="text-sm font-semibold text-teal-800 bg-teal-100 px-3 py-1 rounded-full hover:bg-teal-200"
          >
            Project History
          </Link>
          <Link
            href="/#inputs"
            className="text-sm font-semibold text-blue-700 bg-blue-100 px-3 py-1 rounded-full hover:bg-blue-200"
          >
            ← Change options
          </Link>
        </div>
      </div>
    </header>
  );
};

export default Navbar;
