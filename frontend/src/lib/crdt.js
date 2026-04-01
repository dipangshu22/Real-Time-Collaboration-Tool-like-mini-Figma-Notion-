export const getMetaTuple = (item) => {
  if (!item?.meta) return [0, ""];
  return [Number(item.meta.timestamp || 0), String(item.meta.actor || "")];
};

export const shouldApplyIncoming = (incoming, current) => {
  if (!current) return true;
  const [incomingTs, incomingActor] = getMetaTuple(incoming);
  const [currentTs, currentActor] = getMetaTuple(current);

  if (incomingTs > currentTs) return true;
  if (incomingTs < currentTs) return false;
  return incomingActor >= currentActor;
};

export const listToMap = (items) =>
  (items || []).reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {});

export const visibleSortedNotes = (notesMap) =>
  Object.values(notesMap || {})
    .filter((note) => !note.deleted)
    .sort((a, b) => Number(a.position || 0) - Number(b.position || 0));

export const visibleShapes = (shapeMap) =>
  Object.values(shapeMap || {}).filter((shape) => !shape.deleted);

export const visibleDrawings = (drawingMap) =>
  Object.values(drawingMap || {}).filter((drawing) => !drawing.deleted);

export const visibleFiles = (fileMap) =>
  Object.values(fileMap || {}).filter((fileCard) => !fileCard.deleted);

export const presenceListToMap = (presenceList) =>
  (presenceList || []).reduce((acc, user) => {
    acc[user.user_id] = user;
    return acc;
  }, {});
