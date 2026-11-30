import { GROUPS } from "@/data/options";

interface GroupTabsProps {
  currentGroup: number;
  setCurrentGroup: (index: number) => void;
}

const GroupTabs = ( {currentGroup, setCurrentGroup} : GroupTabsProps) => {
  return (
    <div className="flex flex-wrap gap-2 mb-6">
      {GROUPS.map((group, index) => (
        <button
          key={group.title}
          type="button"
          onClick={() => setCurrentGroup(index)}
          className={`flex items-center gap-2 min-h-10 pl-1.5 pr-3 py-1.5 rounded-full
            border-2 border-slate-900 text-sm font-bold shadow-[0_3px_0] shadow-slate-900
            ${currentGroup === index ? "bg-rose-100" : "bg-white"}`}
        >
          <span className="w-6 h-6 rounded-full bg-slate-900 text-white grid place-items-center text-sm">
            {index + 1}
          </span>
          {group.tab}
        </button>
      ))}
    </div>
  );
};

export default GroupTabs;
