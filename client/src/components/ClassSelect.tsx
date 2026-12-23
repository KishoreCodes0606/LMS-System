import type { SelectHTMLAttributes } from 'react';
import { classKey, type ClassInfo } from '../lib/classes';
import { Select } from './ui';

/** Choose one class by its full name: subject, programme, batch, semester and section. */
export function ClassSelect({ classes, placeholder = 'Choose a class', ...props }: { classes: ClassInfo[]; placeholder?: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <Select {...props}>
      <option value="">{classes.length ? placeholder : 'No class to choose'}</option>
      {classes.map((row) => (
        <option key={classKey(row)} value={classKey(row)}>
          {row.code} {row.title}, {row.section_label}
        </option>
      ))}
    </Select>
  );
}

export const pickClass = (value: FormDataEntryValue | string | null) => {
  const [course_id, section_id] = String(value ?? '').split('-').map(Number);
  return { course_id, section_id };
};
