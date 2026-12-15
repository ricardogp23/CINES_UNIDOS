import { LoginForm } from "@/components/LoginForm";
import { LoginHero } from "@/components/LoginHero";

export default function LoginPage() {
  return (
    <main className="flex h-dvh w-full overflow-hidden bg-surface">
      <LoginForm />
      <LoginHero />
    </main>
  );
}
