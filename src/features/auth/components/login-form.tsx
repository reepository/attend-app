'use client';

import { SyntheticEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { loginAdmin } from '@/features/auth/actions/auth';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Form, FormField, FormFieldError, FormInput, FormLabel } from '@/components/ui/form';

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const passwordRequirements = [
  { test: (val: string) => val.length > 0, message: 'Password is required' },
  { test: (val: string) => !/\s/.test(val), message: 'Password must not contain spaces' },
  { test: (val: string) => val.length >= 8, message: 'Password must be at least 8 characters' },
  {
    test: (val: string) => /[a-z]/.test(val),
    message: 'Password must include at least one lowercase letter',
  },
  {
    test: (val: string) => /[A-Z]/.test(val),
    message: 'Password must include at least one uppercase letter',
  },
  {
    test: (val: string) => /[0-9]/.test(val),
    message: 'Password must include at least one number',
  },
  {
    test: (val: string) => /[^A-Za-z0-9\s]/.test(val),
    message: 'Password must include at least one special character',
  },
];

export function LoginForm({ redirectTo }: { redirectTo: string }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [serverError, setServerError] = useState('');
  const [pending, setPending] = useState(false);

  const validateEmail = (val: string) => {
    const trimmed = val.trim();
    const err = !trimmed
      ? 'Email address is required'
      : !emailRegex.test(trimmed)
        ? 'Please enter a valid email address'
        : '';
    setEmailError(err);
    return !err;
  };

  const validatePassword = (val: string) => {
    const failed = passwordRequirements.find((rule) => !rule.test(val));
    const err = failed ? failed.message : '';
    setPasswordError(err);
    return !err;
  };

  const handleSubmit = async (e: SyntheticEvent) => {
    e.preventDefault();
    setServerError('');

    const isEmailValid = validateEmail(email);
    const isPasswordValid = validatePassword(password);
    if (!isEmailValid || !isPasswordValid) return;

    setPending(true);
    const formData = new FormData();
    formData.set('email', email.trim());
    formData.set('password', password);

    const { error } = await loginAdmin(formData);
    if (error) {
      setServerError(error.message);
      setPending(false);
      return;
    }

    router.push(redirectTo);
    router.refresh();
  };

  return (
    <Card className="p-0! ring-0! overflow-visible bg-background">
      <CardHeader className="px-0!">
        <CardTitle className="text-3xl">Login</CardTitle>
        <CardDescription>Login to your account to use the app</CardDescription>
      </CardHeader>

      <CardContent className="px-0">
        {serverError && (
          <Alert variant="destructive" className="mb-4">
            <p>{serverError}</p>
          </Alert>
        )}

        <Form id="loginForm" onSubmit={handleSubmit} noValidate>
          <FormField data-error={emailError ? 'true' : undefined}>
            <FormLabel htmlFor="email">Email address</FormLabel>
            <FormInput
              id="email"
              name="email"
              type="email"
              placeholder="admin@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                validateEmail(e.target.value);
              }}
              onBlur={(e) => validateEmail(e.target.value)}
              required
            />
            <FormFieldError>{emailError}</FormFieldError>
          </FormField>

          <FormField data-error={passwordError ? 'true' : undefined}>
            <FormLabel htmlFor="password">Password</FormLabel>
            <FormInput
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              placeholder="********"
              minLength={8}
              required
              autoComplete="current-password"
              value={password}
              onFocus={() => setShowPassword(true)}
              onBlur={(e) => {
                setShowPassword(false);
                validatePassword(e.target.value);
              }}
              onChange={(e) => {
                setPassword(e.target.value);
                validatePassword(e.target.value);
              }}
            />
            <FormFieldError>{passwordError}</FormFieldError>
          </FormField>
        </Form>
      </CardContent>

      <CardFooter className="px-0 pb-0 bg-transparent border-none!">
        <Button type="submit" form="loginForm" disabled={pending} className="w-full">
          {pending ? 'Logging in...' : 'Login'}
        </Button>
      </CardFooter>
    </Card>
  );
}
