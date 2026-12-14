// The Locum kit in React. Screens import from here and never style from scratch:
//   import { Slip, CatchSlip, StandInPicker, HandoffRow, IoBoard, Button } from '../../kit';
// tokens.css and components.css are loaded by main.tsx; this module adds the screen layouts and the React port's few rules.
// The /kit route (screens/kit) shows every component in every state, composed into the product's screens.
import '@design/screens.css';
import '../styles/kit-react.css';

export * from './types';
export * from './util';
export * from './icons';
export * from './brand';
export * from './primitives';
export * from './week';
export * from './inout';
export * from './picker';
export * from './slip';
export * from './thread';
export * from './handoff';
export * from './board';
export * from './parts';
export * from './adapters';
