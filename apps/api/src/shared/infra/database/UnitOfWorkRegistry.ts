import { Injectable } from '@nestjs/common';
import type { Entity, UowRepository } from '@gac/core';

/** An aggregate class. Aggregates have private constructors, so this matches on the prototype instead. */
type EntityClass<E extends Entity<unknown>> = { readonly prototype: E; readonly name: string };

/** Explicit aggregate -> repository map, filled by each module on init. */
@Injectable()
export class UnitOfWorkRegistry {
  private readonly repositories = new Map<unknown, UowRepository<Entity<unknown>>>();

  register<E extends Entity<unknown>>(entity: EntityClass<E>, repository: UowRepository<E>): void {
    if (this.repositories.has(entity)) throw new Error(`repository already registered for ${entity.name}`);
    this.repositories.set(entity, repository as unknown as UowRepository<Entity<unknown>>);
  }

  for(entity: Entity<unknown>): UowRepository<Entity<unknown>> {
    const repository = this.repositories.get(entity.constructor);
    if (!repository) throw new Error(`no repository registered for ${entity.constructor.name}`);
    return repository;
  }
}
