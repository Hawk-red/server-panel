// Данные общего механизма «название и цвет кнопки» (lib/button-looks.ts): GET/PUT /api/button-looks/<страница>
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import type { ButtonLooks } from '@/lib/button-looks'

type Reply = { looks: ButtonLooks; palette: string[]; icons?: string[] }

export function useButtonLooks(page: string) {
  const qc = useQueryClient()
  const key = ['button-looks', page]
  const q = useQuery({ queryKey: key, queryFn: async () => (await api.get<Reply>(`/button-looks/${page}`)).data, staleTime: 5 * 60_000 })
  const put = useMutation({
    mutationFn: async (v: { id: string; label?: string | null; color?: string | null; icon?: string | null }) =>
      (await api.put<Reply>(`/button-looks/${page}/${encodeURIComponent(v.id)}`, { label: v.label, color: v.color, icon: v.icon })).data,
    onSuccess: (d) => qc.setQueryData(key, d),
    onError: () => toast.error('Не удалось сохранить кнопку'),
  })
  return { looks: q.data?.looks, save: put.mutate, pending: put.isPending }
}
