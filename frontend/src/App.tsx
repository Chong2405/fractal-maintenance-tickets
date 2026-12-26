import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Wrench } from "lucide-react";

const queryClient = new QueryClient();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <main className="mx-auto max-w-3xl px-6 py-12">
        <h1 className="flex items-center gap-3 text-2xl font-semibold">
          <Wrench aria-hidden="true" />
          Maintenance tickets
        </h1>
      </main>
    </QueryClientProvider>
  );
}
