import type { Metadata } from 'next';
import { CreateEmployeeForm } from '@/components/admin/create-employee-form';
import EmployeesDataTable from '@/components/islands/employees-data-table';
import { FaceEnrollModal } from '@/components/islands/face-enroll-modal';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { fetchEmployeesDirectory } from '@/lib/employees';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Attend - Employees',
};

export default async function AdminEmployeesPage() {
  const initialDirectory = await fetchEmployeesDirectory({
    page: 1,
    pageSize: 10,
    sortBy: 'id',
    sortDir: 'asc',
  });

  return (
    <div className="flex gap-3 p-5">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Employee directory ({initialDirectory.totalCount})</CardTitle>
          <CardDescription>
            Manage employee profiles, geofence exemptions, and rotatable personal check-in links.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <EmployeesDataTable initialData={initialDirectory} />
        </CardContent>
      </Card>

      <CreateEmployeeForm />
      <FaceEnrollModal />
    </div>
  );
}

