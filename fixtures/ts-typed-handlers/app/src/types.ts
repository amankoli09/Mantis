export enum UserRole {
  Admin = 'admin',
  Member = 'member',
}

export type UserStatus = 'active' | 'suspended' | 'pending';

export interface CreateUserBody {
  email: string;
  role: UserRole;
  status: UserStatus;
  bio?: string;
  tags: string[];
}

export interface UserParams {
  id: string;
}

export interface UserQuery {
  limit?: number;
  search?: string;
}

export interface FullItem {
  id: string;
  title: string;
  description?: string;
  count: number;
}

export type PickedItem = Pick<FullItem, 'title'>;
export type OmittedItem = Omit<FullItem, 'id'>;
export type PartialItem = Partial<FullItem>;

export type ComplexConditional<T> = T extends string ? string : number;

export interface UnsupportedBody {
  raw: ComplexConditional<string>;
}
