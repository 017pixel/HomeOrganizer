class ListSwipeManager {
  constructor(containerId, { onEdit, onDelete, threshold = 60 }) {
    const list = document.getElementById(containerId);
    let active;
    let suppressClick = false;
    list.addEventListener('click', (event) => {
      const row = event.target.closest('.list-item');
      if (row && (!suppressClick || !event.detail)) onEdit(Number(row.dataset.taskId));
    });
    list.addEventListener('pointerdown', (event) => {
      const row = event.target.closest('.list-item');
      if (!row || !event.isPrimary || event.button !== 0) return;
      suppressClick = false;
      active = { row, id: event.pointerId, x: event.clientX, y: event.clientY };
      row.setPointerCapture(event.pointerId);
    });
    list.addEventListener('pointermove', (event) => {
      if (event.pointerId !== active?.id) return;
      const dx = event.clientX - active.x;
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(event.clientY - active.y)) return;
      suppressClick = true;
      active.row.style.transition = 'none';
      active.row.style.transform = 'translateX(' + Math.max(-96, Math.min(96, dx)) + 'px)';
      active.row.parentElement.dataset.action = dx < 0 ? 'Löschen' : 'Bearbeiten';
    });
    const finish = (event) => {
      if (event.pointerId !== active?.id) return;
      const { x, y, row } = active;
      active = null;
      const dx = event.clientX - x;
      row.style.transition = row.style.transform = '';
      if (
        event.type !== 'pointerup' ||
        Math.abs(dx) < threshold ||
        Math.abs(dx) < Math.abs(event.clientY - y)
      )
        return;
      suppressClick = true;
      (dx < 0 ? onDelete : onEdit)(Number(row.dataset.taskId));
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      list.addEventListener(type, finish);
  }
}
window.ListSwipeManager = ListSwipeManager;
