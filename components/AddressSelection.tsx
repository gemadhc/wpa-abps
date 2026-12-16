'use client';

import { useState } from 'react';
import { toast } from '@/lib/toast';
import { Dialog } from '@headlessui/react';
import { X } from 'lucide-react';
import { changeDefaultAddress, createAddress} from "../actions/session.js"
import NewAddress from "./NewAddress"
import { reportError } from "@/lib/api"
import { Button, IconButton } from "./ui"

export default function AddressSelection({addresses = [], reload}) {
  const [isOpen, setIsOpen] = useState(false);
  const finalAddress = addresses.find((elm) => elm.isDefault == true)

  const handleAddressChange = (addressId: number) => {
    changeDefaultAddress(addressId).then(() => { toast('Start address changed'); reload(); }).catch(reportError)
    setIsOpen(false);
  };

  const handleClose = () => {
    setIsOpen(false);
  };

  const handleNew = (obj)=>{
    createAddress(obj).then(() =>{
      reload()
      setIsOpen(false);
    }).catch(reportError)
  }

  return (
    <div>
      {finalAddress ? (
        <p className="mb-3 text-sm text-slate-700">
          <strong className="text-slate-900">{finalAddress.label}</strong><br />
          {finalAddress.street}<br />
          {finalAddress.city}, {finalAddress.state} {finalAddress.zipcode}
        </p>
      ) : (
        <p className="mb-3 text-sm text-slate-600">No start address chosen.</p>
      )}

      <Button variant="secondary" onClick={() => setIsOpen(true)}>Change</Button>

      <Dialog open={isOpen} onClose={handleClose} className="relative z-50">
        <div className="fixed inset-0 bg-black/40" aria-hidden="true" />
        <div className="fixed inset-0 flex items-end justify-center sm:items-center sm:p-4">
          <Dialog.Panel className="max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 pb-safe text-slate-900 sm:max-w-sm sm:rounded-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2">
              <Dialog.Title className="text-base font-semibold">Route start address</Dialog.Title>
              <IconButton label="Close" onClick={handleClose}><X className="h-5 w-5" /></IconButton>
            </div>

            <p className="mb-2 text-sm font-semibold text-slate-700">Your saved addresses</p>
            <ul className="mb-4 space-y-2">
              {addresses.map((address) => (
                <li key={address.id}>
                  <button
                    type="button"
                    onClick={() => handleAddressChange(address.id)}
                    aria-current={address.isDefault ? 'true' : undefined}
                    className={`w-full rounded-xl border px-3 py-2 text-left text-sm ${
                      address.isDefault ? 'border-slate-800 bg-slate-100' : 'border-slate-300 bg-white'
                    }`}
                  >
                    <strong className="text-slate-900">{address.label}</strong><br />
                    {address.street} {address.city} {address.state} {address.zipcode}
                  </button>
                </li>
              ))}
            </ul>

            <NewAddress handleNew={handleNew} />
          </Dialog.Panel>
        </div>
      </Dialog>
    </div>
  );
}
