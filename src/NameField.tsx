import { useId } from "react";
import { MAX_NAME_LENGTH } from "../convex/lib/limits";

type Props = Readonly<{
  label: string;
  name: string;
  /** True for a field the person just asked for, so they can type straight away. */
  takesFocus: boolean;
  onChange: (name: string) => void;
  onRemove: (() => void) | undefined;
}>;

export function NameField({ label, name, takesFocus, onChange, onRemove }: Props) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="row">
        <input
          id={id}
          value={name}
          required
          autoFocus={takesFocus}
          maxLength={MAX_NAME_LENGTH}
          autoComplete="off"
          onChange={(event) => onChange(event.target.value)}
        />
        {onRemove && (
          <button
            type="button"
            className="quiet"
            aria-label={`Remove ${name.trim() || label.toLowerCase()}`}
            onClick={onRemove}
          >
            Remove
          </button>
        )}
      </div>
    </div>
  );
}
