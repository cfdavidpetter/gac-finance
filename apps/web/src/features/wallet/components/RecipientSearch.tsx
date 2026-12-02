'use client';

import { type UserSearchResult, UserSearchLimits } from '@gac/contracts';
import { Loader2Icon, SearchIcon } from 'lucide-react';
import { type KeyboardEvent, useId, useState } from 'react';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { messageFor } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { useUserSearch } from '../hooks';
import { Initials } from './Initials';

type Props = { onSelect: (user: UserSearchResult) => void };

/** Combobox: type a name, surname or email, pick with the mouse or the arrow keys and Enter. */
export function RecipientSearch({ onSelect }: Props) {
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const search = useUserSearch(text);
  const ids = { input: useId(), hint: useId(), list: useId() };

  const items = search.enabled ? (search.data?.items ?? []) : [];
  const expanded = items.length > 0;
  const optionId = (index: number) => `${ids.list}-${index}`;

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!expanded) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => (i + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => (i - 1 + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = items[active];
      if (chosen) onSelect(chosen);
    }
  }

  return (
    <Field>
      <FieldLabel htmlFor={ids.input}>Para quem?</FieldLabel>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-muted-foreground" aria-hidden />
        <Input
          id={ids.input}
          role="combobox"
          aria-expanded={expanded}
          aria-controls={ids.list}
          aria-autocomplete="list"
          aria-activedescendant={expanded ? optionId(active) : undefined}
          aria-describedby={ids.hint}
          autoComplete="off"
          autoFocus
          className="pl-9"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        {search.isFetching && (
          <Loader2Icon className="absolute inset-y-0 right-3 my-auto size-4 animate-spin text-muted-foreground" aria-hidden />
        )}
      </div>
      <FieldDescription id={ids.hint}>Nome, sobrenome ou e-mail</FieldDescription>

      <ul id={ids.list} role="listbox" aria-label="Pessoas encontradas" className={cn('flex flex-col gap-1', !expanded && 'hidden')}>
        {items.map((user, index) => (
          <li
            key={user.id}
            id={optionId(index)}
            role="option"
            aria-selected={index === active}
            className={cn(
              'flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm',
              index === active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
            )}
            onMouseEnter={() => setActive(index)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSelect(user)}
          >
            <Initials name={user.name} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{user.name}</span>
              <span className="truncate text-muted-foreground">{user.maskedEmail}</span>
            </span>
          </li>
        ))}
      </ul>

      <p role="status" className="text-sm text-muted-foreground">
        {statusText(text, search)}
      </p>
    </Field>
  );
}

function statusText(text: string, search: ReturnType<typeof useUserSearch>): string {
  if (text.trim().length < UserSearchLimits.minQueryLength) return text.trim() ? `Digite ao menos ${UserSearchLimits.minQueryLength} letras.` : '';
  if (search.isError) return messageFor(search.error.code);
  if (!search.settled) return 'Buscando…';
  const count = search.data?.items.length ?? 0;
  if (count === 0) return `Nenhuma pessoa encontrada para "${text.trim()}".`;
  return count === 1 ? '1 pessoa encontrada.' : `${count} pessoas encontradas.`;
}
