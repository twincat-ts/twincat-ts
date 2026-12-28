import type { FieldButtonProps, FieldInputProps, FieldSelectProps } from "./control-props.ts";

/** The button a field draws when the app supplies none. */
export function PlainButton(props: FieldButtonProps) {
  return <button {...props} />;
}

/** The input a field draws when the app supplies none. */
export function PlainInput(props: FieldInputProps) {
  return <input {...props} />;
}

/** The dropdown a field draws when the app supplies none, natively disabled while off. */
export function PlainSelect({ value, onValueChange, options, placeholder, offReason, ...attributes }: FieldSelectProps) {
  return (
    <select
      {...attributes}
      value={value}
      disabled={offReason !== undefined}
      title={offReason}
      onChange={(event) => {
        onValueChange(event.target.value);
      }}
    >
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
