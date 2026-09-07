import type { User } from '../../domain/user';

export const USER_REPOSITORY = Symbol('UserRepository');

export interface CreateUserData {
  id?: string;
  username: string;
  passwordHash: string;
  isActive?: boolean;
}

export interface UserRepository {
  findByUsername(username: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  create(data: CreateUserData): Promise<User>;
}
