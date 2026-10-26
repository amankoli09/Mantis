export interface User {
  id: string;
  email: string;
  name?: string;
}

export interface CreateUserBody {
  email: string;
  name?: string;
}

export type Role = 'admin' | 'user' | 'guest';
