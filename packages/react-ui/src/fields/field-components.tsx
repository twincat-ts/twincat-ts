import { type ComponentType, createContext, type ReactNode, useContext, useMemo } from "react";

import type { FieldButtonProps, FieldInputProps, FieldSelectProps } from "./control-props.ts";
import { PlainButton, PlainInput, PlainSelect } from "./plain-controls.tsx";

/** The components the fields draw with. */
interface FieldComponents {
  readonly Input: ComponentType<FieldInputProps>;
  readonly Button: ComponentType<FieldButtonProps>;
  readonly Select: ComponentType<FieldSelectProps>;
}

const plainComponents: FieldComponents = { Input: PlainInput, Button: PlainButton, Select: PlainSelect };

const FieldComponentsContext = createContext(plainComponents);

/** What an app passes the fields; a component left out draws as plain HTML. */
export interface FieldComponentsProviderProps extends Partial<FieldComponents> {
  readonly children: ReactNode;
}

/** Sets the components the fields below draw with; the nearest provider wins, with no merging. */
export function FieldComponentsProvider({ Input, Button, Select, children }: FieldComponentsProviderProps) {
  const components = useMemo(
    () => ({
      Input: Input ?? plainComponents.Input,
      Button: Button ?? plainComponents.Button,
      Select: Select ?? plainComponents.Select,
    }),
    [Input, Button, Select],
  );

  return <FieldComponentsContext value={components}>{children}</FieldComponentsContext>;
}

/** The components the nearest provider set, or the plain ones without a provider. */
export function useFieldComponents(): FieldComponents {
  return useContext(FieldComponentsContext);
}
