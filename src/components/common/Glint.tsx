import React from 'react';
import './Glint.css';

/** Displays a Glint amount with the shared currency icon. */
export default function Glint({ amount }: { amount: number }) {
  return <span className="glint"><span className="glint-mark" aria-hidden="true" />{amount.toLocaleString()}<span className="sr-only"> Glint</span></span>;
}
