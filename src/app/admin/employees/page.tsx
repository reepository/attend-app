import type { Metadata } from 'next';
import {
  CreateEmployeeForm,
  EmployeeStats,
  EmployeesDataTable,
  FaceEnrollModal,
} from '@/features/employees';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Attend - Employees',
};

export default function AdminEmployeesPage() {
  return (
    <div className="flex flex-col gap-5 p-5">
      <EmployeeStats />

      <Card>
        <CardHeader>
          <CardTitle>Employee directory</CardTitle>
          <CardDescription>
            Manage employee profiles, geofence exemptions, and rotatable personal check-in links.
          </CardDescription>
          <CardAction>
            <CreateEmployeeForm />
          </CardAction>
        </CardHeader>

        <CardContent>
          <EmployeesDataTable />
        </CardContent>
      </Card>

      <FaceEnrollModal />
    </div>
  );
}
