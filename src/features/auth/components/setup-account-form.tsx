'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, User } from 'lucide-react';
import { setupInitialAdmin } from '@/features/auth/actions/auth';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Form,
  FormField,
  FormFieldDescription,
  FormFieldError,
  FormInput,
  FormLabel,
} from '@/components/ui/form';
import { Alert } from '@/components/ui/alert';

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

export function SetupAccountForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [nameError, setNameError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [serverError, setServerError] = useState('');
  const [pending, setPending] = useState(false);

  const validateName = (val: string) => {
    const trimmed = val.trim();
    const err = !trimmed
      ? 'Full name is required'
      : trimmed.length < 2
        ? 'Name must be at least 2 characters'
        : '';
    setNameError(err);
    return !err;
  };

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

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setServerError('');

    const isNameValid = validateName(name);
    const isEmailValid = validateEmail(email);
    const isPasswordValid = validatePassword(password);
    if (!isNameValid || !isEmailValid || !isPasswordValid) return;

    setPending(true);
    const formData = new FormData();
    formData.set('name', name.trim());
    formData.set('email', email.trim());
    formData.set('password', password);

    const { error } = await setupInitialAdmin(formData);
    if (error) {
      setServerError(error.message);
      setPending(false);
      return;
    }

    router.push('/admin');
    router.refresh();
  };

  return (
    <Card className="p-0! ring-0! overflow-visible bg-background">
      <CardHeader className="px-0!">
        <CardTitle className="text-3xl">Create super admin</CardTitle>
        <CardDescription>You need Super Admin account to use the app</CardDescription>
      </CardHeader>

      <CardContent className="px-0">
        {serverError && (
          <Alert variant="destructive" className="mb-4">
            <p>{serverError}</p>
          </Alert>
        )}

        <Form id="setupForm" onSubmit={handleSubmit} noValidate>
          <FormField data-error={nameError ? 'true' : undefined}>
            <FormLabel htmlFor="name">Full name</FormLabel>
            <FormInput
              id="name"
              name="name"
              type="text"
              placeholder="System Admin"
              required
              minLength={2}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                validateName(e.target.value);
              }}
              onBlur={(e) => validateName(e.target.value)}
            />
            <FormFieldError>{nameError}</FormFieldError>
            <FormFieldDescription>
              Make sure to enter your full government name
            </FormFieldDescription>
          </FormField>

          <FormField data-error={emailError ? 'true' : undefined}>
            <FormLabel htmlFor="email">Email address</FormLabel>
            <FormInput
              id="email"
              name="email"
              type="email"
              placeholder="admin@example.com"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                validateEmail(e.target.value);
              }}
              onBlur={(e) => validateEmail(e.target.value)}
            />
            <FormFieldError>{emailError}</FormFieldError>
            <FormFieldDescription>
              This will be used as your primary email address
            </FormFieldDescription>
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
              autoComplete="new-password"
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

      <CardFooter className="flex flex-col gap-2 px-0 pb-0 bg-transparent border-none!">
        <Button type="submit" form="setupForm" disabled={pending} className="w-full">
          {pending ? 'Setting up...' : 'Complete setup'}
          <User className="size-4 stroke-3" />
        </Button>

        <Link href="/login" className={buttonVariants({ variant: 'ghost' })}>
          Already have an account? Login
        </Link>
      </CardFooter>
    </Card>
  );
}
