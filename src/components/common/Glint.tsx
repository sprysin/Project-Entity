import React from 'react';
import './Glint.css';

/** A Glint amount with its currency mark, a G with a bar through it read like $. */
export default function Glint({ amount }: { amount: number }) {
  return <span className="glint"><span className="glint-mark" aria-hidden="true">G</span>{amount.toLocaleString()}<span className="sr-only"> Glint</span></span>;
}
