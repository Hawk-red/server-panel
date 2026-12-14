import { useEffect, useRef, useState } from 'react'
import { LayoutEditContext } from './layout-edit'
import { Main } from './main'
import { usePublishPageTools } from './page-tools'

type PageProps = {
  /** Название раздела. На странице не выводится (шапки и заголовков нет — владелец убрал их, 2026-12-14); имя во
   *  вкладке браузера и на экране «Домой» — из бокового меню (hooks/use-manifest-link.ts) */
  title?: string
  /** Описание под заголовком — тоже не выводится (см. title) */
  description?: React.ReactNode
  /** Кнопки страницы (Portainer, «Найти устройства» и т. п.) — строкой справа над содержимым */
  actions?: React.ReactNode
  children?: React.ReactNode
  /** Страница с перетаскиваемыми блоками (SortableBlocks): в боковом меню под логотипом — «Изменить раскладку» (↑↓) */
  layoutPage?: string
  /** «Пульт»: плотнее отступы (вкладки считают высоту окна сами) */
  bare?: boolean
}

// Общий каркас страницы раздела. Шапки нет: сворачивание меню — нажатием на логотип (и Cmd/Ctrl+B), ↑↓ — в меню,
// выбор вида — в «Оформлении», на телефоне меню открывает плавающая кнопка (mobile-menu-button.tsx)
export function Page({ actions, children, layoutPage, bare = false }: PageProps) {
  const [editing, setEditing] = useState(false)
  // Режим изменения порядка относится к конкретному набору блоков (например, к вкладке): при смене страницы/вкладки выключаем
  const prevLayoutPage = useRef(layoutPage)
  useEffect(() => {
    if (prevLayoutPage.current !== layoutPage) {
      setEditing(false)
      prevLayoutPage.current = layoutPage
    }
  }, [layoutPage])
  usePublishPageTools(layoutPage ? { editing, setEditing } : null)

  const content = (
    <Main compact={bare} className={bare ? 'pt-3 md:pt-4' : 'pt-4'}>
      {actions && <div className='mb-4 flex flex-wrap items-center justify-end gap-2 empty:hidden'>{actions}</div>}
      {children}
    </Main>
  )
  return layoutPage ? <LayoutEditContext.Provider value={{ page: layoutPage, editing, setEditing }}>{content}</LayoutEditContext.Provider> : content
}
