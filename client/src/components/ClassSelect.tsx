import { useState, type SelectHTMLAttributes } from 'react';
import { classKey, type ClassInfo } from '../lib/classes';
import { Select } from './ui';

const LONG = 25;

/** Choose one class by its full name. Somebody with many classes chooses the section first. */
export function ClassSelect({ classes, placeholder = 'Choose a class', ...props }: { classes: ClassInfo[]; placeholder?: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  const given = classes.find((row) => classKey(row) === (props.value ?? props.defaultValue));
  const [section, setSection] = useState(given?.section_id ?? 0);
  if (classes.length <= LONG) {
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
  const sections = [...new Map(classes.map((row) => [row.section_id, row.section_label])).entries()].sort(([, a], [, b]) => a.localeCompare(b, undefined, { numeric: true }));
  return (
    <span className="grid gap-2">
      <Select aria-label="Section" value={section} disabled={props.disabled} onChange={(event) => setSection(Number(event.target.value))}>
        <option value={0}>Choose a section first</option>
        {sections.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </Select>
      <Select key={section} {...props} aria-label="Subject" disabled={props.disabled || !section}>
        <option value="">{section ? 'Choose a subject' : 'Then the subject'}</option>
        {classes
          .filter((row) => row.section_id === section)
          .map((row) => (
            <option key={classKey(row)} value={classKey(row)}>
              {row.code} {row.title}
            </option>
          ))}
      </Select>
    </span>
  );
}

export const pickClass = (value: FormDataEntryValue | string | null) => {
  const [course_id, section_id] = String(value ?? '').split('-').map(Number);
  return { course_id, section_id };
};
