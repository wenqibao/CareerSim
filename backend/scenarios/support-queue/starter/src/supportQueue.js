export function createSupportQueue() {
  const tickets = new Map();

  function accept({ code, title, priority }) {
    tickets.set(code, { code, title, priority });
    return true;
  }

  function close(code) {
    return tickets.delete(code);
  }

  function listOpen() {
    return Array.from(tickets.values(), ticket => ({ ...ticket }));
  }

  return { accept, close, listOpen };
}
