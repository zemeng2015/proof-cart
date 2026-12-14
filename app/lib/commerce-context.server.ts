import {createContext} from 'react-router';
import type {PlannerDependencies} from '../features/planner/planner';
import type {cartForms} from '../features/cart/cart-ui.server';

/** Injected only by the trusted Storefront host. The default worker uses fixtures. */
export type CommerceServices = Readonly<{
  planner: PlannerDependencies;
  forms: Pick<typeof cartForms, 'publish' | 'submit'>;
}>;
export const commerceContext = createContext<CommerceServices | null>(null);
