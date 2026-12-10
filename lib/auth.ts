import { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";

import { PRELAUNCH_EXEMPT_USER_IDS } from "@/lib/onboarding/constants";
import { readOnboardingComplete } from "@/lib/onboarding/serverStatus";

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
  ],
  session: { strategy: "jwt" },
  pages: { signIn: "/" },
  callbacks: {
    async jwt({ token, account, trigger, session }) {
      if (account) {
        token.id = token.sub;
      }
      if (token.sub && PRELAUNCH_EXEMPT_USER_IDS.includes(token.sub)) {
        token.onboarded = true;
      } else if (account || trigger === "update") {
        // Derive onboarding from Firestore on sign-in and on session refresh.
        // The update() payload is client-controlled and is deliberately ignored:
        // trusting session.onboarded let any user skip onboarding from devtools.
        const complete = await readOnboardingComplete(token.sub);
        if (complete !== null) token.onboarded = complete;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.sub ?? token.id;
        (session.user as any).onboarded = token.onboarded ?? false;
      }
      return session;
    },
  },
};
