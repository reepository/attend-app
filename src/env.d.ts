/// <reference path="../.astro/types.d.ts" />

declare namespace App {
  interface Locals {
    admin: {
      id: number;
      email: string;
      name: string;
      role: 'ADMIN' | 'SUPER_ADMIN';
      isActive: boolean;
      sessionVersion: number;
    } | null;
  }
}
