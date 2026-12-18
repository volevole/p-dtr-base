// ToolEditPage.js
import React from 'react';
import { createEntityEdit } from './factories/EntityEditFactory';

const ToolEditPage = createEntityEdit({
  entityName: 'Инструмент',
  entityType: 'tool',
  tableName: 'tools',
  pageTitleEdit: (entity) => `Редактирование инструмента: ${entity?.name}`,
  fields: [
    {
      name: 'name',
      label: 'Наименование инструмента',
      required: true,
      placeholder: 'Например: Микроскоп, Стетоскоп, Нож хирургический...'
    },
    {
      name: 'description',
      label: 'Подробное описание',
      type: 'textarea',
      rows: 8,
      placeholder: 'Опишите назначение, особенности использования, характеристики инструмента...'
    },
    {
      name: 'display_order',
      label: 'Порядок отображения',
      type: 'number',
      defaultValue: 0
    }
  ],
  hasMedia: true
});

export default ToolEditPage;
