import { withAuth } from "next-auth/middleware";

export default withAuth({
  pages: {
    signIn: "/",
  },
});

export const config = {
  // /onboarding only: /onboarding/under-18 stays open to everyone.
  matcher: ["/dashboard/:path*", "/onboarding"],
};
