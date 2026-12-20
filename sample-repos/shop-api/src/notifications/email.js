/**
 * Sends the order confirmation email. Currently logs instead of calling the mail provider.
 */
// TODO: replace console logging with the real mail provider
async function sendOrderConfirmation(userId, order) {
  const body = renderOrderEmail(order);
  console.log(`[email] to user ${userId}: ${body}`);
}

function renderOrderEmail(order) {
  return `Thanks for your order #${order.id}. Total: ₹${order.totals.total}`;
}

module.exports = { sendOrderConfirmation };
