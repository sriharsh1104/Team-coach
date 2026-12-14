import { IsIn, IsString } from 'class-validator';

export const STAFF_ROLES = ['MANAGER', 'EDITOR'] as const;

export class AssignStaffDto {
  @IsString()
  userId: string;

  @IsIn(STAFF_ROLES)
  role: (typeof STAFF_ROLES)[number];
}
