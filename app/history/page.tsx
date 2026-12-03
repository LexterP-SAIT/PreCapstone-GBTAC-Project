import type { Metadata } from "next";
import Navbar from "@/components/NavBar";
import ProjectHistory from "@/components/ProjectHistory";

export const metadata: Metadata = {
  title: "Project History · Building Simulation",
  description: "View and reopen past EnergyPlus simulation batches",
};

const HistoryPage = () => {
  return (
    <div className="min-h-screen bg-white font-sans text-slate-800 pb-16">
      <Navbar />
      <ProjectHistory />
    </div>
  );
};

export default HistoryPage;
