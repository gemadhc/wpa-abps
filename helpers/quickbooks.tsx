import { businessDate } from '../lib/dates';

export  const getLine = (lineItems) => {
    return lineItems
      .filter((item) => item.qb_id)
      .map((item) => {
        const quantity = parseFloat(item.quantity || 0);
        const unitPrice = parseFloat(item.unitPriceDefined || 0);
        const amount = quantity * unitPrice;
        return {
          Amount: amount,
          DetailType: 'SalesItemLineDetail',
          Description: item.description || 'Item',
          SalesItemLineDetail: {
            ItemRef: { value: item.qb_id.toString() }, // the QuickBooks item (same as the office portal)
            Qty: quantity,
            UnitPrice: unitPrice,
            TaxCodeRef: item.taxable ? { value: 'TAX' } : { value: 'NON' },
          },
        };
      });
  };

export const customerReference = ( customer) =>{
  return(
    { value: customer}
  )
}

 export const formatAddress = (source) => {
    if (!source || !source.street) return undefined;
    return {
      Line1: source.street || '',
      Line2: source.care_of || '',
      City: source.city || '',
      CountrySubDivisionCode: source.state || '',
      PostalCode: source.zipcode || '',
    };
  };

  export const getCustomFields = (invoice, address, billing) => [
    {
      DefinitionId: '1',
      Name: 'P.O. Number',
      Type: 'StringType',
      StringValue: invoice.purchase_order || '',
    },
    {
      DefinitionId: '2',
      Name: 'Sales Tax Code',
      Type: 'StringType',
      StringValue: address.sales_tax || '',
    },
    {
      DefinitionId: '3',
      Name: 'Phone Number',
      Type: 'StringType',
      StringValue: billing.phone || '',
    },
  ];

  // Pacific-time date: toISOString() (UTC) dated evening payments tomorrow
  export const getTxnDate = () => businessDate();

// -------------------------------------------------------
// Sales receipt (same shape as the office portal's getSalesBody)
// -------------------------------------------------------

export type ReceiptPayment =
  | { method: 'CARD'; merchant: 'paytrace' | 'quickbooks'; transactionId: string | number }
  | { method: 'CASH' }
  | { method: 'CHECK'; checkNumber: string }

// CARD: the API fills in the payment method ID from AWS (/{env}/quickbooks/method_id)
const METHOD_REF: Record<string, { value?: string; name: string }> = {
  CARD: { name: 'Visa' },
  CASH: { value: process.env.CASH_METHOD_REF, name: 'Cash' },
  CHECK: { value: process.env.CHECK_METHOD_REF, name: 'Check' },
}

/** Line items that can't go on a receipt (not linked to a QuickBooks item). */
export const unlinkedItems = (lineItems: any[]) => (lineItems || []).filter((item) => !item?.qb_id)

export function buildSalesReceipt({ invoice, address, billing, customerId, lineItems, email, payment }: {
  invoice: any; address: any; billing: any; customerId: any; lineItems: any[]; email?: string; payment: ReceiptPayment
}) {
  const ref = METHOD_REF[payment.method]
  const merchantName = payment.method === 'CARD' ? (payment.merchant === 'paytrace' ? 'PayTrace' : 'QuickBooks Payments') : null
  // DocNumber max 21 characters in QuickBooks
  const docNumber = (payment.method === 'CARD' ? `PP-${payment.transactionId}` : `PP-${invoice?.id}`).slice(0, 21)
  const receiptEmail = email || billing?.email

  const body: any = {
    Line: getLine(lineItems),
    CustomerRef: { value: String(customerId) },
    TxnDate: getTxnDate(),
    BillAddr: formatAddress(billing),
    ShipAddr: formatAddress(address),
    CustomField: getCustomFields(invoice || {}, address || {}, billing || {}),
    DocNumber: docNumber,
    PrivateNote: payment.method === 'CARD'
      ? `Field card payment via ${merchantName}, transaction ${payment.transactionId}, invoice ${invoice?.id}`
      : `Field ${payment.method.toLowerCase()} payment, invoice ${invoice?.id}`,
    BillEmail: receiptEmail ? { Address: receiptEmail } : undefined,
  }
  if (ref.value || payment.method === 'CARD') body.PaymentMethodRef = ref
  if (payment.method === 'CHECK' && payment.checkNumber) body.PaymentRefNum = String(payment.checkNumber).slice(0, 21)
  return body
}





  