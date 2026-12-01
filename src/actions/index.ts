import { attendanceActions } from './attendance';
import { authActions } from './auth';
import { employeeActions } from './employees';
import { settingsActions } from './settings';
import { shiftActions } from './shifts';

export const server = {
  auth: authActions,
  employees: employeeActions,
  shifts: shiftActions,
  settings: settingsActions,
  attendance: attendanceActions,
};
