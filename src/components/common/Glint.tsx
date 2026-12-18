import React from 'react';
import './Glint.css';

/** Displays a Glint amount with the shared currency icon. */
export default function Glint({ amount, showGain = false }: { amount: number; showGain?: boolean }) {
  return <span className="glint">{showGain && <span>+</span>}<span className="glint-mark" aria-hidden="true" />{amount.toLocaleString()}<span className="sr-only"> Glint</span></span>;
}
