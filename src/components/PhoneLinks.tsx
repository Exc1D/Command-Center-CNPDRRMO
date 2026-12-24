import { Fragment } from 'react';
import { phoneNumbers, telHref } from '../lib/nearby';

/** One call link per number: some barangays list two, and a single link dialled both run together. */
export function PhoneLinks({ contact }: { contact: string }) {
  return <>{phoneNumbers(contact).map(number => <Fragment key={number}><br /><a className="phone-link" href={telHref(number)}>{number}</a></Fragment>)}</>;
}
