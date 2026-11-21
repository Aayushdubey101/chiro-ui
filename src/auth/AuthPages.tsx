import { useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { submitAuth, useAuth } from "@/auth/AuthContext";

function Shell({ title, description, children, footer }: { title: string; description: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-secondary p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <p className="text-xs font-semibold tracking-widest text-muted-foreground">CHIRO</p>
          <CardTitle className="text-xl">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
        {footer && <CardFooter className="justify-center text-sm text-muted-foreground">{footer}</CardFooter>}
      </Card>
    </main>
  );
}

function Field({ id, label, ...props }: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={id} required {...props} />
    </div>
  );
}

function Notice({ error, info }: { error?: string | null; info?: string | null }) {
  if (error) return <Alert variant="destructive" role="alert"><AlertCircle className="size-4" /><AlertDescription>{error}</AlertDescription></Alert>;
  if (info) return <Alert role="status"><CheckCircle2 className="size-4" /><AlertDescription>{info}</AlertDescription></Alert>;
  return null;
}

/** Runs an async submit with busy + error state shared by every auth form. */
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); } finally { setBusy(false); }
  };
  return { busy, error, run };
}

const value = (form: FormData, key: string) => String(form.get(key) ?? "");

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const { busy, error, run } = useSubmit();
  if (user) return <Navigate to={from} replace />;
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => { await login(value(form, "email"), value(form, "password")); navigate(from, { replace: true }); });
  };
  return (
    <Shell title="Sign in" description="Welcome back to your workspace." footer={<span>No account? <Link className="underline" to="/signup">Create one</Link></span>}>
      <form onSubmit={onSubmit} className="grid gap-4">
        <Notice error={error} />
        <Field id="email" label="Email" type="email" autoComplete="email" autoFocus />
        <Field id="password" label="Password" type="password" autoComplete="current-password" />
        <Button type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
        <Link className="text-center text-sm text-muted-foreground underline" to="/forgot-password">Forgot password?</Link>
      </form>
    </Shell>
  );
}

export function SignupPage() {
  const { user, signup } = useAuth();
  const navigate = useNavigate();
  const { busy, error, run } = useSubmit();
  if (user) return <Navigate to="/" replace />;
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      await signup(value(form, "full_name"), value(form, "email"), value(form, "password"), value(form, "password_confirm"));
      navigate("/", { replace: true });
    });
  };
  return (
    <Shell title="Create your account" description="Your projects, files and memory stay private to you." footer={<span>Already registered? <Link className="underline" to="/login">Sign in</Link></span>}>
      <form onSubmit={onSubmit} className="grid gap-4">
        <Notice error={error} />
        <Field id="full_name" label="Full name" autoComplete="name" autoFocus />
        <Field id="email" label="Email" type="email" autoComplete="email" />
        <Field id="password" label="Password" type="password" autoComplete="new-password" minLength={10} />
        <p className="-mt-2 text-xs text-muted-foreground">At least 10 characters with a letter and a digit.</p>
        <Field id="password_confirm" label="Confirm password" type="password" autoComplete="new-password" minLength={10} />
        <Button type="submit" disabled={busy}>{busy ? "Creating account…" : "Create account"}</Button>
      </form>
    </Shell>
  );
}

export function ForgotPasswordPage() {
  const { busy, error, run } = useSubmit();
  const [sent, setSent] = useState<string | null>(null);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => { await submitAuth("forgot-password", { email: value(form, "email") }); setSent("If an account exists for that email, a reset link has been sent."); });
  };
  return (
    <Shell title="Reset your password" description="Enter your email and we will send a reset link." footer={<Link className="underline" to="/login">Back to sign in</Link>}>
      <form onSubmit={onSubmit} className="grid gap-4">
        <Notice error={error} info={sent} />
        <Field id="email" label="Email" type="email" autoComplete="email" autoFocus />
        <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</Button>
      </form>
    </Shell>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { busy, error, run } = useSubmit();
  const [done, setDone] = useState(false);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      await submitAuth("reset-password", { token, password: value(form, "password"), password_confirm: value(form, "password_confirm") });
      setDone(true);
    });
  };
  return (
    <Shell title="Choose a new password" description="Signing in again is required on all devices after a reset." footer={<Link className="underline" to="/login">Back to sign in</Link>}>
      {done ? <Notice info="Password updated. You can sign in now." /> : (
        <form onSubmit={onSubmit} className="grid gap-4">
          <Notice error={!token ? "This reset link is missing its token." : error} />
          <Field id="password" label="New password" type="password" autoComplete="new-password" minLength={10} autoFocus />
          <Field id="password_confirm" label="Confirm new password" type="password" autoComplete="new-password" minLength={10} />
          <Button type="submit" disabled={busy || !token}>{busy ? "Updating…" : "Update password"}</Button>
        </form>
      )}
    </Shell>
  );
}

/** Wraps the application: unauthenticated visitors are sent to /login and nothing protected renders. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading, error, retry } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 text-sm text-muted-foreground" role="status" aria-live="polite">
        <Loader2 className="size-5 animate-spin" aria-hidden="true" />
        <span>Checking your session…</span>
      </main>
    );
  }
  if (error && !user) {
    return (
      <Shell title="Can't reach CHIRO" description="We could not confirm your session.">
        <div className="grid gap-4">
          <Notice error={error} />
          <Button type="button" onClick={retry}>Try again</Button>
          <Link className="text-center text-sm text-muted-foreground underline" to="/login">Go to sign in</Link>
        </div>
      </Shell>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}
