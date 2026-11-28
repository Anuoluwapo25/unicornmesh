import { Page } from "@/components/shell";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <Page>{children}</Page>;
}
