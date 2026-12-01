import type { UseCase } from '@gac/core';
import type { UserResponse } from '@gac/contracts';
import type { UserRepository } from '../../domain/repositories/UserRepository.js';
import type { GetMeRequest } from '../dtos/inputs.js';
import { UserNotFoundException } from '../exceptions/index.js';
import { toUserResponse } from '../mappers/responses.js';

export class GetMeUseCase implements UseCase<GetMeRequest, UserResponse> {
  constructor(private readonly users: UserRepository) {}

  async execute(request: GetMeRequest): Promise<UserResponse> {
    const user = await this.users.findById(request.props.userId);
    if (!user) throw new UserNotFoundException();
    return toUserResponse(user);
  }
}
