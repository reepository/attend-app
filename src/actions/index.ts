import { authActions } from './auth';
import { employeeActions } from './employees';
import { shiftActions } from './shifts';

export const server = {
  auth: authActions,
  employees: employeeActions,
  shifts: shiftActions,
};
