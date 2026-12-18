// UsefulnessEditPage.js
import React from 'react';
import { createEntityEdit } from './factories/EntityEditFactory';

const UsefulnessEditPage = createEntityEdit({
  entityName: 'Полезность',
  entityType: 'usefulness',
  tableName: 'usefulness',
  listPath: '/usefulness',
  pageTitleNew: 'Создание новой полезности',
  pageTitleEdit: (entity) => `Редактирование полезности: ${entity?.name}`,
  successCreate: 'Полезность успешно создана!',
  successUpdate: 'Полезность успешно обновлена!',
  fields: [
    {
      name: 'name',
      label: 'Название полезности',
      required: true,
      placeholder: 'Например: Полезные ссылки, Методика работы, Чек-лист...'
    },
    {
      name: 'display_order',
      label: 'Порядок отображения',
      type: 'number',
      defaultValue: 0,
      hint: 'Чем меньше число, тем выше в списке'
    },
    {
      name: 'is_active',
      label: 'Активность',
      type: 'checkbox',
      checkboxLabel: 'Полезность активна (отображается в списках)',
      defaultValue: true,
      hint: 'Если снять галочку, полезность будет скрыта из выпадающих списков, но останется в базе данных'
    },
    {
      name: 'description',
      label: 'Подробное описание',
      type: 'textarea',
      rows: 8,
      placeholder: 'Опишите, что это за полезность, как её использовать, какие ссылки или материалы приложены...'
    }
  ],
  hasMedia: true
});

export default UsefulnessEditPage;
