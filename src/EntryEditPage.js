// EntryEditPage.js
import React from 'react';
import { createEntityEdit } from './factories/EntityEditFactory';

const EntryEditPage = createEntityEdit({
  entityName: 'Заход',
  entityType: 'entry',
  tableName: 'entries',
  pageTitleEdit: (entity) => `Редактирование захода: ${entity?.name}`,
  fields: [
    {
      name: 'name',
      label: 'Название захода',
      required: true,
      placeholder: 'Например: Заход от слабой мышцы, Заход от тотального гипертонуса...'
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
      checkboxLabel: 'Заход активен (отображается в списках)',
      defaultValue: true,
      hint: 'Если снять галочку, заход будет скрыт из выпадающих списков, но останется в базе данных'
    },
    {
      name: 'description',
      label: 'Подробное описание алгоритма',
      type: 'textarea',
      rows: 8,
      placeholder: 'Опишите алгоритм захода: последовательность действий, критерии выбора, особенности применения...'
    }
  ],
  hasMedia: true
});

export default EntryEditPage;
