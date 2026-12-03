import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAppForm } from '@/shared/hooks';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, ArrowLeft, Building2, Eye, EyeOff, Lock, LogIn, Mail } from 'lucide-react';
import { useAuth } from '@/core/auth/auth-context';
import { isBackendEnabled } from '@/core/persistence/backendSession';
import { ApiError } from '@/core/api';
import { FormField } from '@/shared/components/forms/FormField';
import { TextInput } from '@/shared/components/forms/TextInput';
import { Button } from '@/shared/components/common/Button';
import { getErrorMessage } from '@/shared/utils/errors';
import { loginSchema, type LoginValues } from '@/features/auth/schemas/securitySchemas';
import { resolvePostLoginPath } from '@/core/routing';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, status } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const demo = import.meta.env.DEV && !isBackendEnabled();
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useAppForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: demo ? 'admin@quickerp.test' : '', password: '', remember: true },
  });

  if (status === 'captcha_pending') return <Navigate to="/security-check" replace />;
  if (status === 'mfa_pending') return <Navigate to="/two-factor" replace />;

  const submit = async (values: LoginValues) => {
    try {
      const result = await login(values.email, values.password, values.remember);
      if (result.status === 'captcha_required') navigate('/security-check');
      else if (result.status === 'mfa_required') navigate('/two-factor');
      else navigate(resolvePostLoginPath(result.user, (location.state as { from?: string } | null)?.from));
    } catch (error) {
      if (error instanceof ApiError && error.isMaintenance) {
        navigate('/maintenance');
        return;
      }
      setError('root', { message: getErrorMessage(error, 'Unable to sign in.') });
    }
  };

  return (
    <div>
      <Link
        to="/"
        className="mb-4 inline-flex items-center gap-1.5 rounded-md text-xs font-medium text-slate-500 transition-colors hover:text-[#7045c2] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7045c2]"
      >
        <ArrowLeft size={14} aria-hidden="true" />
        Back to home
      </Link>

      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#211b31]">Sign in</h1>
        <p className="mt-1 text-sm text-slate-500">
          Use the email address your company registered for you.
        </p>
      </div>

      {errors.root?.message && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-sm text-red-700"
        >
          <AlertCircle size={17} className="mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
          <span>{errors.root.message}</span>
        </div>
      )}

      <form className="mt-5 space-y-4" onSubmit={handleSubmit(submit)} noValidate>
        <FormField label="Email address" htmlFor="login-email" required error={errors.email?.message}>
          <div className="relative">
            <Mail
              size={16}
              className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <TextInput
              id="login-email"
              type="email"
              autoComplete="email"
              autoFocus
              placeholder="name@company.lk"
              className="h-10.5 rounded-xl pl-10"
              error={Boolean(errors.email || errors.root)}
              {...register('email')}
            />
          </div>
        </FormField>

        <FormField label="Password" htmlFor="login-password" required error={errors.password?.message}>
          <div className="relative">
            <Lock
              size={16}
              className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <TextInput
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter your password"
              className="h-10.5 rounded-xl pr-11 pl-10"
              error={Boolean(errors.password || errors.root)}
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute inset-y-0 right-0 grid w-10.5 place-items-center rounded-r-xl text-slate-400 transition-colors hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#7045c2]"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
        </FormField>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <label className="flex cursor-pointer items-center gap-2 text-slate-600 select-none">
            <input
              type="checkbox"
              className="size-4 rounded border-slate-300 accent-[#7045c2]"
              {...register('remember')}
            />
            Keep me signed in
          </label>
          <Link
            className="font-medium text-[#7045c2] transition-colors hover:text-[#5d34a9] hover:underline"
            to="/forgot-password"
          >
            Forgot password?
          </Link>
        </div>

        <Button
          type="submit"
          variant="primary"
          className="h-10.5 w-full rounded-xl bg-[#7045c2] text-[15px] shadow-sm shadow-[#7045c2]/25 hover:bg-[#5d34a9]"
          isLoading={isSubmitting}
          leftIcon={<LogIn size={17} />}
        >
          Sign in
        </Button>
      </form>

      <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#ece8f4] bg-[#f8f6fc] px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">
        <Building2 size={15} className="mt-0.5 shrink-0 text-[#7045c2]" aria-hidden="true" />
        <p>No account yet? Your company administrator adds users in Settings.</p>
      </div>

      {demo && (
        <p className="mt-3 rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2 text-xs leading-relaxed text-amber-800">
          Demo mode: sign-in is simulated in the browser. Test password: QuickERP123! Demo two-factor code: 123456.
        </p>
      )}
    </div>
  );
}
