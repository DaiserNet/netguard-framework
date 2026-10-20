import { Injectable } from '@nestjs/common';
import type { UserRepository, CreateUserData } from '../../application/ports/user.repository';
import { User } from '../../domain/user';
import { PrismaService } from '../../../../shared/infrastructure/persistence/prisma.service';
import type { User as PrismaUser } from '../../../../generated/prisma/client';

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByUsername(username: string): Promise<User | null> {
    const record = await this.prisma.user.findUnique({
      where: { username },
    });
    return record ? this.toDomain(record) : null;
  }

  async findById(id: string): Promise<User | null> {
    const record = await this.prisma.user.findUnique({
      where: { id },
    });
    return record ? this.toDomain(record) : null;
  }

  async create(data: CreateUserData): Promise<User> {
    const record = await this.prisma.user.create({
      data: {
        ...(data.id ? { id: data.id } : {}),
        username: data.username,
        passwordHash: data.passwordHash,
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      },
    });
    return this.toDomain(record);
  }

  private toDomain(record: PrismaUser): User {
    return new User({
      id: record.id,
      username: record.username,
      passwordHash: record.passwordHash,
      isActive: record.isActive,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }
}
