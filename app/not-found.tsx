import { ErrorScreen } from "@/components/ui/ErrorScreen";

export default function NotFound() {
  return (
    <ErrorScreen
      title="Page not found"
      message="This link doesn't lead anywhere. It may have moved, or the address has a typo."
      homeHref="/"
      homeLabel="Go to SATAT"
    />
  );
}
