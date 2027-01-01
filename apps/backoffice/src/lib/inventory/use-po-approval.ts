import { useFetch } from "@/lib/use-fetch";

/** Whether the person signed in may approve orders, and who may. Nobody may until the answer is in. */
export function usePoApproval(): { ready: boolean; canApprove: boolean; approver: string } {
  const { data } = useFetch<{ canApprove: boolean; approver: string }>("/api/inventory/po-approval");
  return { ready: !!data, canApprove: data?.canApprove ?? false, approver: data?.approver ?? "the approver" };
}
