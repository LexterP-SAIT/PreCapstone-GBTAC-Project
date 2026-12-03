import { GROUPS } from "@/data/options";

interface SelectionSummaryProps {
  selections: number[][];
  currentGroup: number;
}

// The "Your selections so far" cards. Shows the ticked options of every group.
const SelectionSummary = ({
  selections,
  currentGroup,
}: SelectionSummaryProps) => {
  return (
    <>
      <h3 className="mt-9 mb-3 text-sm font-extrabold tracking-widest uppercase text-slate-500">
        Your selections so far
      </h3>
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {GROUPS.map((group, index) => {
          const ticked = selections[index];
          return (
            <li
              key={group.key}
              className={`flex flex-col items-start gap-2.5 p-4 min-h-28 rounded-2xl
                border-2 border-slate-900 shadow-[0_3px_0] shadow-slate-900
                ${index === currentGroup ? "bg-rose-100" : "bg-white"}`}
            >
              <span className="flex items-center gap-2.5 w-full">
                <span className="w-7 h-7 rounded-full bg-slate-900 text-white grid place-items-center text-base font-extrabold shrink-0">
                  {index + 1}
                </span>
                <span className="font-extrabold text-lg text-slate-900">
                  {group.tab}
                </span>
              </span>
              {ticked.length > 0 ? (
                <span className="flex flex-wrap gap-1.5">
                  {ticked.map((position) => (
                    <span
                      key={position}
                      className="text-base font-bold px-3.5 py-1 rounded-full bg-slate-200 text-slate-900"
                    >
                      {group.options[position].short}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="text-base font-semibold text-slate-400">
                  Not picked yet
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
};

export default SelectionSummary;
