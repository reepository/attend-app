import { and, asc, count, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import { employeeFaceEmbeddingTable, employeeTable } from '@/db/schema';

export type EmployeeSortKey =
  | 'id'
  | 'name'
  | 'employeeCode'
  | 'department'
  | 'allowOffsite'
  | 'faceSampleCount'
  | 'isActive';

export interface EmployeeQueryParams {
  page?: number;
  pageSize?: number;
  sortBy?: EmployeeSortKey;
  sortDir?: 'asc' | 'desc';
  search?: string;
}

export interface EmployeeRow {
  id: number;
  employeeCode: string;
  name: string;
  department: string | null;
  personalToken: string;
  allowOffsite: boolean;
  isActive: boolean;
  faceSampleCount: number;
}

export interface EmployeesDirectoryResponse {
  rows: EmployeeRow[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const getOrderColumn = (sortBy: EmployeeSortKey) => {
  switch (sortBy) {
    case 'name':
      return employeeTable.name;
    case 'employeeCode':
      return employeeTable.employeeCode;
    case 'department':
      return employeeTable.department;
    case 'allowOffsite':
      return employeeTable.allowOffsite;
    case 'faceSampleCount':
      return count(employeeFaceEmbeddingTable.id);
    case 'isActive':
      return employeeTable.isActive;
    case 'id':
    default:
      return employeeTable.id;
  }
};

export const fetchEmployeesDirectory = async (
  params: EmployeeQueryParams = {}
): Promise<EmployeesDirectoryResponse> => {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 10));
  const sortBy: EmployeeSortKey = params.sortBy ?? 'id';
  const sortDir = params.sortDir === 'desc' ? 'desc' : 'asc';
  const search = params.search?.trim() ?? '';

  const conditions: SQL[] = [];
  if (search) {
    const pattern = `%${search}%`;
    const searchCond = or(
      ilike(employeeTable.name, pattern),
      ilike(employeeTable.employeeCode, pattern),
      ilike(employeeTable.department, pattern)
    );
    if (searchCond) conditions.push(searchCond);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [{ value: totalCount }] = await db
    .select({ value: count() })
    .from(employeeTable)
    .where(whereClause);

  const orderExpr =
    sortDir === 'desc'
      ? desc(getOrderColumn(sortBy))
      : asc(getOrderColumn(sortBy));

  const rawRows = await db
    .select({
      id: employeeTable.id,
      employeeCode: employeeTable.employeeCode,
      name: employeeTable.name,
      department: employeeTable.department,
      personalToken: employeeTable.personalToken,
      allowOffsite: employeeTable.allowOffsite,
      isActive: employeeTable.isActive,
      faceSampleCount: count(employeeFaceEmbeddingTable.id),
    })
    .from(employeeTable)
    .leftJoin(
      employeeFaceEmbeddingTable,
      eq(employeeTable.id, employeeFaceEmbeddingTable.employeeId)
    )
    .where(whereClause)
    .groupBy(employeeTable.id)
    .orderBy(orderExpr, asc(employeeTable.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    rows: rawRows.map((r) => ({
      id: r.id,
      employeeCode: r.employeeCode,
      name: r.name,
      department: r.department,
      personalToken: r.personalToken,
      allowOffsite: r.allowOffsite,
      isActive: r.isActive,
      faceSampleCount: Number(r.faceSampleCount ?? 0),
    })),
    totalCount,
    page,
    pageSize,
    totalPages,
  };
};

