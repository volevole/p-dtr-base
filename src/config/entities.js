// src/config/entities.js — единый реестр сущностей (общий для клиента и сервера)
// table     — имя таблицы в БД
// nameField — поле с человекочитаемым именем
// path      — сегмент URL сущности (/tool/5), list — путь к списку
// one       — имя в единственном числе; gender — m/f/n для склонения сообщений
// media     — можно ли привязывать медиафайлы

const ENTITIES = {
  muscle:         { table: 'muscles',            nameField: 'name_ru', route: 'muscle',                  list: 'muscles',         label: 'Мышцы',                   one: 'Мышца',                  gender: 'm', media: true },
  organ:          { table: 'organs',             nameField: 'name',    route: 'organ',                   list: 'organs',          label: 'Органы',                  one: 'Орган',                  gender: 'm', media: true },
  meridian:       { table: 'meridians',          nameField: 'name',    route: 'meridian',                list: 'meridians',       label: 'Меридианы',               one: 'Меридиан',               gender: 'm', media: true },
  dysfunction:    { table: 'dysfunctions',       nameField: 'name',    route: 'dysfunction',             list: 'dysfunctions',    label: 'Дисфункции',              one: 'Дисфункция',             gender: 'f', media: true },
  muscle_group:   { table: 'muscle_groups',      nameField: 'name',    route: 'group',                   list: 'groups',          label: 'Группы мышц',             one: 'Группа мышц',            gender: 'f', media: true },
  receptor:       { table: 'receptors',          nameField: 'name',    route: 'receptor',                list: 'receptors',       label: 'Рецепторы',               one: 'Рецептор',               gender: 'm', media: true },
  receptor_class: { table: 'receptor_classes',   nameField: 'name',    route: 'receptor_class',          list: 'receptor_classes',label: 'Классы рецепторов',       one: 'Класс рецепторов',       gender: 'm', media: true },
  tool:           { table: 'tools',              nameField: 'name',    route: 'tool',                    list: 'tools',           label: 'Инструменты',             one: 'Инструмент',             gender: 'm', media: true },
  entry:          { table: 'entries',            nameField: 'name',    route: 'entry',                   list: 'entries',         label: 'Заходы',                  one: 'Заход',                  gender: 'm', media: true },
  usefulness:     { table: 'usefulness',         nameField: 'name',    route: 'usefulness',              list: 'usefulness',      label: 'Полезности',              one: 'Полезность',             gender: 'f', media: true },
  videocard:      { table: 'videoseminar_cards', nameField: 'title',   route: 'admin/videoseminarcard',  list: 'admin/videocards',label: 'Карточки видеосеминаров', one: 'Карточка видеосеминара', gender: 'f', media: true },
  user:           { table: 'users',              nameField: 'name',    route: null,                      list: 'admin/users',     label: 'Пользователи',            one: 'Пользователь',           gender: 'm', media: true }
};

const SUPPORTED_ENTITIES = Object.keys(ENTITIES);

// Сущности, к которым можно привязывать медиа
const MEDIA_ENTITIES = SUPPORTED_ENTITIES.filter(e => ENTITIES[e].media);

// Сообщение об успехе с правильным родом: "Полезность успешно создана!"
const VERBS = {
  m: { create: 'создан',    update: 'обновлён'   },
  f: { create: 'создана',   update: 'обновлена'  },
  n: { create: 'создано',   update: 'обновлено'  }
};
const successMessage = (entityType, isNew) => {
  const e = ENTITIES[entityType];
  return `${e.one} успешно ${isNew ? VERBS[e.gender].create : VERBS[e.gender].update}!`;
};

// Ссылки (карточка / список)
const entityPath = (entityType, id) =>
  entityType === 'user' ? '/larchik/admin/users' : `/larchik/${ENTITIES[entityType].route}/${id}`;

const entityListPath = (entityType) =>
  `/larchik/${ENTITIES[entityType].list}`;

module.exports = { ENTITIES, SUPPORTED_ENTITIES, MEDIA_ENTITIES, successMessage, entityPath, entityListPath };
