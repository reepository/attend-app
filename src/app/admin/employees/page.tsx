import type { Metadata } from 'next';
import {
  CreateEmployeeForm,
  EmployeesDataTable,
  FaceEnrollModal,
} from '@/features/employees';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Attend - Employees',
};

export default function AdminEmployeesPage() {
  return (
    <div className="flex gap-3 p-5">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Employee directory</CardTitle>
          <CardDescription>
            Manage employee profiles, geofence exemptions, and rotatable personal check-in links.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <EmployeesDataTable />
        </CardContent>
      </Card>

      <CreateEmployeeForm />
      <FaceEnrollModal />
    </div>
  );
}
