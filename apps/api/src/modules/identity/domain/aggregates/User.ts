import { AggregateRoot, EntityIdVO, InvalidValueException } from '@gac/core';
import { UserRegistered } from '../events/UserRegistered.js';
import { Email } from '../vo/Email.js';
import { PersonName } from '../vo/PersonName.js';
import { normalizeForSearch } from '../vo/SearchQuery.js';

type UserProps = {
  /** Keycloak `sub`: the link between the local user and the identity provider. */
  subject: string;
  email: Email;
  name: PersonName;
  createdAt: Date;
};

export type RegisterUserInput = {
  subject: string;
  email: string;
  firstName: string;
  lastName: string;
  now: Date;
};

export type RestoreUserInput = {
  id: string;
  subject: string;
  email: string;
  firstName: string;
  lastName: string;
  createdAt: Date;
  version: number;
};

export class User extends AggregateRoot<UserProps> {
  private constructor(props: UserProps, id?: EntityIdVO, version?: number) {
    super(props, id, version);
  }

  static register(input: RegisterUserInput): User {
    const subject = input.subject.trim();
    if (!subject) throw new InvalidValueException('subject is required');

    const user = new User({
      subject,
      email: new Email(input.email),
      name: new PersonName(input.firstName, input.lastName),
      createdAt: input.now,
    });
    user.raiseEvent(
      new UserRegistered(
        { userId: user.id.value, email: user.email, firstName: user.firstName, lastName: user.lastName },
        input.now,
      ),
    );
    return user;
  }

  /** Rebuilds a persisted user. Raises no events. */
  static restore(input: RestoreUserInput): User {
    return new User(
      {
        subject: input.subject,
        email: new Email(input.email),
        name: new PersonName(input.firstName, input.lastName),
        createdAt: input.createdAt,
      },
      new EntityIdVO(input.id),
      input.version,
    );
  }

  get subject(): string {
    return this.props.subject;
  }

  get email(): string {
    return this.props.email.value;
  }

  get firstName(): string {
    return this.props.name.firstName;
  }

  get lastName(): string {
    return this.props.name.lastName;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  /** What the recipient search matches against: name, surname and email, normalized. */
  get searchText(): string {
    return normalizeForSearch(`${this.firstName} ${this.lastName} ${this.email}`);
  }
}
