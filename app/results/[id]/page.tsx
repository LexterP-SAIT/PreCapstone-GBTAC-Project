import { Suspense } from "react";
import { notFound } from "next/navigation";
import ResultsView from "@/components/ResultsReview";
import { getResults } from "@/lib/api";

// The folder is called [id], so /results/20261121-210529-584 hands us { id: "20261121-210529-584" }.
interface PageProps {
  params: Promise<{ id: string }>;
}

const ResultsContent = async ({ params }: PageProps) => {
  const { id } = await params;
  const batch = await getResults(id);
  if (!batch) notFound();

  return <ResultsView results={batch.results} />;
};

// A Server Component: it gets the finished results from the Java server before the page is sent.
const ResultsPage = ({ params }: PageProps) => {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-white font-sans text-slate-600 p-8">
          Loading results...
        </div>
      }
    >
      <ResultsContent params={params} />
    </Suspense>
  );
};

export default ResultsPage;
