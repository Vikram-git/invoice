import NextAuth, { CredentialsSignin, type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { verify } from "@node-rs/argon2";
import { authenticator } from "otplib";
import { prismaSystem } from "./db";
import { decryptSecret } from "./crypto";
import { loginSchema } from "./validation";
import { checkRateLimit, getClientIp } from "./rate-limit";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      email: string;
      name: string;
      isEmailVerified: boolean;
    } & DefaultSession["user"];
  }
}

/** Auth.js only forwards `code` to the client for CredentialsSignin subclasses. */
export class AuthErrorWithCode extends CredentialsSignin {
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  secret: process.env.AUTH_SECRET,
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 12 // 12 hours
  },
  cookies: {
    sessionToken: {
      name:
        process.env.NODE_ENV === "production"
          ? "__Secure-exlathena.session-token"
          : "exlathena.session-token",
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production"
      }
    }
  },
  pages: {
    signIn: "/login"
  },
  providers: [
    Credentials({
      name: "Email & Password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        totpCode: { label: "2FA Code", type: "text" }
      },
      async authorize(rawCredentials, request) {
        const parsed = loginSchema.safeParse(rawCredentials);
        if (!parsed.success) {
          return null;
        }

        const email = parsed.data.email.toLowerCase();
        const ip = request?.headers ? getClientIp(request.headers) : "unknown";
        const perAccount = checkRateLimit(`login:acct:${email}`, 10, 15 * 60 * 1000);
        const perIp = checkRateLimit(`login:ip:${ip}`, 50, 15 * 60 * 1000);
        if (!perAccount.allowed || !perIp.allowed) {
          throw new AuthErrorWithCode(
            "RATE_LIMITED",
            "Too many sign-in attempts. Please wait 15 minutes and try again."
          );
        }

        const user = await prismaSystem.user.findUnique({
          where: { email }
        });
        if (!user) {
          return null;
        }

        const validPw = await verify(user.passwordHash, parsed.data.password).catch(
          () => false
        );
        if (!validPw) {
          return null;
        }

        if (user.totpEnabled && user.totpSecretEncrypted) {
          const code = (parsed.data.totpCode || "").replace(/\s+/g, "");
          if (!code) {
            throw new AuthErrorWithCode("TOTP_REQUIRED", "Two-factor code required");
          }
          const secret = decryptSecret(user.totpSecretEncrypted);
          const ok = authenticator.check(code, secret);
          if (!ok) {
            throw new AuthErrorWithCode("TOTP_INVALID", "Invalid two-factor code");
          }
        }

        await prismaSystem.user.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date() }
        });

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          isEmailVerified: Boolean(user.emailVerifiedAt)
        };
      }
    })
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.sub = user.id;
        token.email = user.email;
        token.name = user.name;
        token.isEmailVerified = Boolean(
          (user as { isEmailVerified?: boolean }).isEmailVerified
        );
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) {
        session.user.id = token.sub;
        session.user.email = String(token.email || "");
        session.user.name = String(token.name || "");
        session.user.isEmailVerified = Boolean(token.isEmailVerified);
      }
      return session;
    }
  }
});
