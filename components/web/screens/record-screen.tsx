"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { RecordDetail } from "@/components/web/record-detail"
import { RecordExplorationPicker } from "@/components/web/record-exploration-picker"
import {
  Calendar,
  ChevronRight,
  ChevronDown,
  Plus,
  BookOpen
} from "lucide-react"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import { getRecords, getRecordArchiveCounts } from "@/lib/api/records"
import { getCategories } from "@/lib/api/categories"
import { getEmotionEmoji } from "@/lib/emotion"
import type { Category, RecordListItem, RecordArchiveCount } from "@/lib/api/types"

// 활동 잔디(히트맵)는 실제 기록 데이터가 쌓인 뒤 다시 붙이기로 미룸 — 지금은 숨김
// function generateHeatmapData(...) { ... }
// function ActivityHeatmap(...) { ... }

const RECORDS_PAGE_SIZE = 20

function formatDateShort(dateStr: string) {
  const [, month, day] = dateStr.split("-").map(Number)
  return `${month}월 ${day}일`
}

interface WriteRecordData {
  mode: "create" | "edit"
  userExplorationId: number
  recordId?: number
  explorationName: string
  explorationCategory: string
  completedAt?: string
}

interface RecordScreenProps {
  onWriteRecord?: (data: WriteRecordData) => void
  onContinueExploration?: (id: string) => void
}

export function RecordScreen({ onWriteRecord, onContinueExploration }: RecordScreenProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const recordIdParam = searchParams.get("recordId")
  const [records, setRecords] = useState<RecordListItem[]>([])
  const [archiveCounts, setArchiveCounts] = useState<RecordArchiveCount[]>([])
  const [loading, setLoading] = useState(true)
  // 다른 화면(완료 탐험 상세 등)에서 특정 기록으로 바로 딥링크할 수 있게 URL의 recordId를 초기값으로 씀
  const [selectedRecordId, setSelectedRecordId] = useState<number | null>(
    recordIdParam ? Number(recordIdParam) : null
  )
  const [expandedYears, setExpandedYears] = useState<Record<string, boolean>>({})
  // null이면 전체(연속 피드), 아니면 아카이브에서 콕 찍은 연도/월만 서버에서 받아옴
  const [archiveFilter, setArchiveFilter] = useState<{ year: number; month?: number } | null>(null)
  const [filterLoading, setFilterLoading] = useState(false)
  const [categories, setCategories] = useState<Category[]>([])
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null)
  const [showPicker, setShowPicker] = useState(false)
  const [hasMorePages, setHasMorePages] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const pageRef = useRef(1)
  // 필터를 연달아 바꿨을 때 늦게 도착한 이전 응답이 지금 목록을 덮지 않게 하기 위한 번호
  const requestIdRef = useRef(0)

  useEffect(() => {
    getCategories()
      .then(setCategories)
      .catch(() => {})
  }, [])

  useEffect(() => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    pageRef.current = 1
    getRecords({
      categoryId: selectedCategoryId ?? undefined,
      year: archiveFilter?.year,
      month: archiveFilter?.month,
      page: 1,
      size: RECORDS_PAGE_SIZE,
    })
      .then(({ items, meta }) => {
        if (requestId !== requestIdRef.current) return
        setRecords(items)
        setHasMorePages(meta.hasNext)
      })
      .catch(() => {
        if (requestId !== requestIdRef.current) return
        setRecords([])
        setHasMorePages(false)
        if (archiveFilter) toast.error("기록을 불러오지 못했어요.")
      })
      .finally(() => {
        if (requestId !== requestIdRef.current) return
        setLoading(false)
        setFilterLoading(false)
      })
  }, [selectedCategoryId, archiveFilter])

  const loadMoreRecords = async () => {
    const requestId = requestIdRef.current
    const nextPage = pageRef.current + 1
    setLoadingMore(true)
    try {
      const { items, meta } = await getRecords({
        categoryId: selectedCategoryId ?? undefined,
        year: archiveFilter?.year,
        month: archiveFilter?.month,
        page: nextPage,
        size: RECORDS_PAGE_SIZE,
      })
      if (requestId !== requestIdRef.current) return
      setRecords((prev) => [...prev, ...items])
      pageRef.current = nextPage
      setHasMorePages(meta.hasNext)
    } catch {
      if (requestId === requestIdRef.current) setHasMorePages(false)
    } finally {
      setLoadingMore(false)
    }
  }

  useEffect(() => {
    getRecordArchiveCounts(selectedCategoryId ?? undefined)
      .then(setArchiveCounts)
      .catch(() => {})
  }, [selectedCategoryId])

  const handlePickerPickCompleted = (data: {
    userExplorationId: number
    explorationName: string
    explorationCategory: string
    completedAt?: string
  }) => {
    setShowPicker(false)
    onWriteRecord?.({
      mode: "create",
      userExplorationId: data.userExplorationId,
      explorationName: data.explorationName,
      explorationCategory: data.explorationCategory,
      completedAt: data.completedAt,
    })
  }

  const handlePickerStartNew = (userExplorationId: number) => {
    setShowPicker(false)
    onContinueExploration?.(userExplorationId.toString())
  }

  // 사이드바 연도/월별 개수는 백엔드 집계(archive-counts)로, 실제 목록은 고른 연도/월로 서버에서 받아옴
  const archiveSummary = useMemo(() => {
    return archiveCounts.reduce((acc, { month, count }) => {
      const [year, m] = month.split("-")
      const monthKey = `${Number(m)}월`

      if (!acc[year]) acc[year] = {}
      acc[year][monthKey] = count

      return acc
    }, {} as Record<string, Record<string, number>>)
  }, [archiveCounts])

  const selectedIndex = records.findIndex((r) => r.recordId === selectedRecordId)
  const hasPrev = selectedIndex > 0
  const hasNext = selectedIndex !== -1 && selectedIndex < records.length - 1

  const handleDeleteRecord = (recordId: number) => {
    setRecords((prev) => prev.filter((r) => r.recordId !== recordId))
    setSelectedRecordId(null)
    toast.success("기록을 삭제했어요.")
    getRecordArchiveCounts(selectedCategoryId ?? undefined)
      .then(setArchiveCounts)
      .catch(() => {})
  }

  const handleEditRecord = (data: WriteRecordData) => {
    onWriteRecord?.(data)
  }

  const handlePrevRecord = () => {
    if (hasPrev) setSelectedRecordId(records[selectedIndex - 1].recordId)
  }

  const handleNextRecord = () => {
    if (hasNext) setSelectedRecordId(records[selectedIndex + 1].recordId)
  }

  const toggleYear = (year: string) => {
    setExpandedYears((prev) => ({ ...prev, [year]: !prev[year] }))
  }

  const changeArchiveFilter = (filter: { year: number; month?: number }) => {
    // 이미 고른 연도/월을 다시 누르면 꺼지게(토글) 함 — 별도 "전체 보기" 없이도 빠져나올 수 있게
    const isSame = archiveFilter?.year === filter.year && archiveFilter.month === filter.month
    setFilterLoading(true)
    setArchiveFilter(isSame ? null : filter)
  }

  // records가 이미 최신순 정렬돼있어서, 그 순서 그대로 월 단위로만 묶으면 됨(그룹 자체를 다시 정렬할 필요 없음)
  const groupedRecords = useMemo(() => {
    const groups: { key: string; year: string; month: number; items: RecordListItem[] }[] = []
    for (const record of records) {
      const [year, month] = record.visitedDate.split("-")
      const monthNum = Number(month)
      const key = `${year}-${monthNum}`
      const last = groups[groups.length - 1]
      if (last && last.key === key) {
        last.items.push(record)
      } else {
        groups.push({ key, year, month: monthNum, items: [record] })
      }
    }
    return groups
  }, [records])

  return (
    <div className="space-y-6 pb-20 md:pb-0">
      {/* Record Detail Modal */}
      {selectedRecordId !== null && (
        <RecordDetail
          recordId={selectedRecordId}
          onClose={() => {
            setSelectedRecordId(null)
            if (recordIdParam) router.replace("/record", { scroll: false })
          }}
          onPrev={handlePrevRecord}
          onNext={handleNextRecord}
          onDelete={handleDeleteRecord}
          onEdit={handleEditRecord}
          hasPrev={hasPrev}
          hasNext={hasNext}
        />
      )}

      {/* Exploration Picker (새 기록 진입) */}
      {showPicker && (
        <RecordExplorationPicker
          onClose={() => setShowPicker(false)}
          onPickCompleted={handlePickerPickCompleted}
          onStartNew={handlePickerStartNew}
        />
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-foreground sm:text-2xl">탐험 기록</h1>
          <p className="text-muted-foreground">시간으로 기록된 탐험 아카이브</p>
        </div>
        {/* 모바일은 아래 FAB로, 여기는 데스크탑 전용 */}
        <Button className="hidden shrink-0 gap-2 md:inline-flex" onClick={() => setShowPicker(true)}>
          <Plus className="h-4 w-4" />
          새 기록
        </Button>
      </div>

      {!showPicker && (
        <button
          onClick={() => setShowPicker(true)}
          className="fixed bottom-20 right-4 z-40 flex h-12 items-center gap-1.5 rounded-full bg-primary px-5 text-primary-foreground shadow-lg md:hidden"
        >
          <Plus className="h-5 w-5" />
          <span className="text-sm font-semibold">새 기록</span>
        </button>
      )}

      {/* Category Filter — sticky로 고정. 개수가 늘어나도 높이가 안 커지게 줄바꿈 대신 가로 한 줄 스크롤로 처리 */}
      <div className="sticky top-16 z-20 -mx-4 bg-background md:static md:mx-0">
        <div className="relative">
          <div className="flex gap-2 overflow-x-auto px-4 py-2 md:flex-wrap md:overflow-visible md:px-0 md:py-0">
            <button
              onClick={() => setSelectedCategoryId(null)}
              className={cn(
                "shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-all",
                selectedCategoryId === null
                  ? "bg-primary text-primary-foreground shadow-md"
                  : "bg-secondary text-muted-foreground hover:bg-secondary/80 hover:text-foreground"
              )}
            >
              전체
            </button>
            {categories.map((category) => (
              <button
                key={category.categoryId}
                onClick={() => setSelectedCategoryId(category.categoryId)}
                className={cn(
                  "shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-all",
                  selectedCategoryId === category.categoryId
                    ? "bg-primary text-primary-foreground shadow-md"
                    : "bg-secondary text-muted-foreground hover:bg-secondary/80 hover:text-foreground"
                )}
              >
                {category.name}
              </button>
            ))}
          </div>
          {/* 더 있다는 걸 알려주는 오른쪽 페이드 힌트 — 가로 스크롤은 데스크탑엔 없어서 모바일 전용 */}
          <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent md:hidden" />
        </div>
      </div>

      {loading && !filterLoading ? (
        <div className="grid gap-6 lg:grid-cols-4">
          <div className="lg:col-span-1 h-40 animate-pulse rounded-xl bg-secondary" />
          <div className="lg:col-span-3 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl bg-secondary" />
            ))}
          </div>
        </div>
      ) : records.length === 0 && (!archiveFilter || archiveCounts.length === 0) ? (
        <Card className="py-12">
          <CardContent className="flex flex-col items-center justify-center text-center">
            <p className="text-muted-foreground">
              {selectedCategoryId !== null ? "이 카테고리엔 아직 기록이 없어요." : "아직 기록이 없어요."}
            </p>
            {selectedCategoryId === null && (
              <Button className="mt-4 gap-2" onClick={() => setShowPicker(true)}>
                <BookOpen className="h-4 w-4" />
                첫 기록 남기기
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-4">
          {/* Year/Month Navigation — 스크롤해도 계속 보이게 고정 */}
          <div className="lg:sticky lg:top-20 lg:col-span-1 lg:self-start">
            <Card className="shadow-lg">
              <CardContent className="p-4">
                <h3 className="font-bold text-foreground mb-1 flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-primary" />
                  기록 아카이브
                </h3>
                <p className="mb-3 text-xs text-muted-foreground">
                  눌러서 그 연도/월만 걸러볼 수 있어요.
                </p>
                <div className="space-y-2">
                  {Object.entries(archiveSummary).sort((a, b) => Number(b[0]) - Number(a[0])).map(([year, months]) => (
                    <div key={year}>
                      {/* 펼침/접힘(화살표)과 필터(연도 글자)를 별개 동작으로 분리 — 접어도 필터는 유지되고,
                          이 연도 안의 특정 월이 선택된 상태여도(접혀있어도) 강조색으로 표시됨 */}
                      <div className={cn(
                        "flex items-center rounded-lg transition-colors",
                        archiveFilter?.year === Number(year) ? "bg-primary/10" : "hover:bg-muted"
                      )}>
                        <button
                          onClick={() => changeArchiveFilter({ year: Number(year) })}
                          disabled={filterLoading}
                          className={cn(
                            "flex-1 px-3 py-2 text-left font-semibold",
                            archiveFilter?.year === Number(year) ? "text-primary" : "text-foreground"
                          )}
                        >
                          {year}년
                          {archiveFilter?.year === Number(year) && archiveFilter.month !== undefined && (
                            <span className="ml-1 font-normal">· {archiveFilter.month}월</span>
                          )}
                        </button>
                        <button
                          onClick={() => toggleYear(year)}
                          className="px-3 py-2"
                          aria-label={expandedYears[year] ? "월 목록 접기" : "월 목록 펼치기"}
                        >
                          <ChevronDown className={cn(
                            "h-4 w-4 text-muted-foreground transition-transform",
                            expandedYears[year] && "rotate-180"
                          )} />
                        </button>
                      </div>
                      {expandedYears[year] && (
                        // 모바일은 월이 많아도 세로로 안 쌓이게 가로 한 줄 스크롤 칩, 데스크탑은
                        // 마우스로 스크롤하기 불편하고 칩이 다닥다닥 붙어 지저분해 보여서 원래처럼 세로 리스트로
                        <div className="mt-1 flex gap-1.5 overflow-x-auto pb-1 pl-2 md:flex-col md:gap-1 md:overflow-visible md:pb-0 md:pl-0">
                          {Object.entries(months).sort((a, b) => {
                            const monthA = parseInt(a[0])
                            const monthB = parseInt(b[0])
                            return monthB - monthA
                          }).map(([month, count]) => {
                            const monthNum = parseInt(month)
                            const isActive = archiveFilter?.year === Number(year) && archiveFilter.month === monthNum
                            return (
                            <button
                              key={month}
                              onClick={() => changeArchiveFilter({ year: Number(year), month: monthNum })}
                              disabled={filterLoading}
                              className={cn(
                                "shrink-0 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors md:w-full md:justify-between md:rounded-lg md:px-3 md:py-2 md:text-sm",
                                isActive
                                  ? "bg-primary text-primary-foreground md:bg-primary/10 md:text-primary"
                                  : "bg-secondary text-muted-foreground hover:bg-secondary/80 hover:text-foreground md:bg-transparent md:hover:bg-muted"
                              )}
                            >
                              <span>{month}</span>
                              <span className={cn(
                                "rounded-full px-1.5 py-0.5 text-[11px] md:px-2 md:py-0.5 md:text-xs",
                                isActive ? "bg-primary-foreground/20 md:bg-primary/10" : "bg-background md:bg-secondary"
                              )}>
                                {count}
                              </span>
                            </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* 기본은 전체 기록을 최신순으로 이어서 보여줌(스크롤하는 만큼이 곧 보고 싶은 기간).
              아카이브에서 연도/월을 콕 찍으면 그것만 걸러서 보여줌 */}
          <div className={cn("lg:col-span-3 space-y-6 transition-opacity", filterLoading && "opacity-50")}>
            {/* 카드마다 이미 "OO년 OO월 기록"이라고 나와서 별도 안내 배지는 안 둠 —
                빠져나오려면 아카이브에서 선택된 연도/월을 다시 누르면 꺼짐(토글) */}
            {archiveFilter && records.length === 0 && (
              <p className="py-8 text-center text-muted-foreground">해당 기간의 기록이 없어요.</p>
            )}
            {groupedRecords.map((group) => (
              <Card key={group.key} id={`record-month-${group.year}-${group.month}`} className="shadow-lg scroll-mt-32">
                <CardContent className="p-4">
                  <h3 className="font-bold text-foreground mb-4">
                    {group.year}년 {group.month}월 기록
                  </h3>
                  <div className="space-y-3">
                    {group.items.map((record) => (
                      <button
                        key={record.recordId}
                        onClick={() => setSelectedRecordId(record.recordId)}
                        className="flex w-full min-w-0 items-center gap-4 rounded-xl border border-border p-3 text-left transition-all hover:border-primary/30 hover:bg-muted/30"
                      >
                        {/* 사진이 이 기록을 떠올리게 하는 핵심 단서라 크게 키움 — 카테고리 태그는 아래 메타줄로 내려서 덜 강조 */}
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-primary/10 text-3xl">
                          {record.thumbnailUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={record.thumbnailUrl} alt={record.explorationTitle} className="h-full w-full object-cover" />
                          ) : (
                            "🧭"
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="truncate font-semibold text-foreground">{record.title}</h4>
                          <p className="truncate text-sm text-muted-foreground">{record.explorationTitle}</p>
                          <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                            <span>{record.categoryName}</span>
                            <span>·</span>
                            <span>{formatDateShort(record.visitedDate)}</span>
                            <span>·</span>
                            <span>{getEmotionEmoji(record.emotionCode)} {record.rating}.0</span>
                          </div>
                        </div>
                        <ChevronRight className="hidden h-5 w-5 shrink-0 self-center text-muted-foreground sm:block" />
                      </button>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}
            {hasMorePages && (
              <div className="flex justify-center">
                <Button variant="outline" onClick={loadMoreRecords} disabled={loadingMore || filterLoading}>
                  {loadingMore ? "불러오는 중..." : "더보기"}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
