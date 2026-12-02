import type { UseCase } from '@gac/core';
import { type UserSearchResponse, UserSearchLimits } from '@gac/contracts';
import type { UserRepository } from '../../domain/repositories/UserRepository.js';
import { SearchQuery } from '../../domain/vo/SearchQuery.js';
import type { SearchUsersRequest } from '../dtos/inputs.js';
import { toUserSearchResult } from '../mappers/responses.js';

/** Finds who to send money to. Few results and masked emails: it is a picker, not a directory. */
export class SearchUsersUseCase implements UseCase<SearchUsersRequest, UserSearchResponse> {
  constructor(private readonly users: UserRepository) {}

  async execute(request: SearchUsersRequest): Promise<UserSearchResponse> {
    const query = SearchQuery.parse(request.props.query);
    const users = await this.users.search(query, request.props.userId, UserSearchLimits.maxResults);
    return { items: users.map(toUserSearchResult) };
  }
}
