import { AnimateIcon } from "@animate-ui/react/icons";
import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";

import type { AnimatedIcon } from "@/app/navigation";
import { ArrowRight } from "@/components/animate-ui/icons/arrow-right";
import { Clapperboard } from "@/components/animate-ui/icons/clapperboard";
import { FolderOpen } from "@/components/animate-ui/icons/folder-open";
import { LayoutDashboard } from "@/components/animate-ui/icons/layout-dashboard";
import { Sparkles } from "@/components/animate-ui/icons/sparkles";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// A lista de projetos traz o estado do editor de vídeo: carrega depois da tela inicial.
const ProjectList = lazy(() =>
  import("@/features/video-maker/projects/ProjectList").then((m) => ({ default: m.ProjectList })),
);

interface FeatureCardProps {
  to: string;
  icon: AnimatedIcon;
  title: string;
  description: string;
  cta: string;
  accentClassName: string;
}

function FeatureCard({ to, icon: Icon, title, description, cta, accentClassName }: FeatureCardProps) {
  return (
    <AnimateIcon animateOnHover asChild>
      <Link
        to={to}
        className="group relative flex flex-col items-center gap-2 overflow-hidden rounded-2xl border bg-card px-2 py-3 text-center text-card-foreground transition-all outline-none hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] motion-reduce:active:scale-100 sm:items-start sm:gap-0 sm:p-6 sm:text-left md:p-7"
      >
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute -top-16 -right-16 hidden size-48 rounded-full opacity-25 blur-3xl transition-opacity group-hover:opacity-40 sm:block",
            accentClassName,
          )}
        />
        <div
          className={cn(
            "flex size-10 items-center justify-center rounded-xl text-white shadow-sm sm:size-12",
            accentClassName,
          )}
        >
          <Icon className="size-5 sm:size-6" aria-hidden />
        </div>
        {/* No celular o cartão é um botão: só o ícone e a ação, para os projetos aparecerem logo. */}
        <span className="text-xs leading-tight font-medium text-balance sm:hidden">{cta}</span>
        <h2 className="mt-5 text-lg font-semibold tracking-tight max-sm:sr-only">{title}</h2>
        <p className="mt-1.5 flex-1 text-sm text-muted-foreground max-sm:hidden">{description}</p>
        <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-primary max-sm:hidden">
          {cta}
          <ArrowRight className="size-4" aria-hidden />
        </span>
      </Link>
    </AnimateIcon>
  );
}

export function HomePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="space-y-6 sm:space-y-10">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl md:text-4xl">
          {t("home.greeting")}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground sm:mt-2 sm:text-base">{t("home.subtitle")}</p>
      </section>

      <section className="grid grid-cols-3 gap-2 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
        <FeatureCard
          to="/video-maker"
          icon={Clapperboard}
          title={t("home.videoMaker.title")}
          description={t("home.videoMaker.description")}
          cta={t("home.videoMaker.cta")}
          accentClassName="bg-gradient-to-br from-rose-500 to-orange-400"
        />
        <FeatureCard
          to="/templates"
          icon={Sparkles}
          title={t("home.templates.title")}
          description={t("home.templates.description")}
          cta={t("home.templates.cta")}
          accentClassName="bg-gradient-to-br from-amber-500 to-rose-500"
        />
        <FeatureCard
          to="/photo-collage"
          icon={LayoutDashboard}
          title={t("home.photoCollage.title")}
          description={t("home.photoCollage.description")}
          cta={t("home.photoCollage.cta")}
          accentClassName="bg-gradient-to-br from-violet-500 to-sky-400"
        />
      </section>

      <section>
        <h2 className="text-base font-semibold">{t("home.recent")}</h2>
        <Suspense fallback={null}>
          <ProjectList
            limit={8}
            className="mt-3"
            onOpened={() => void navigate("/video-maker")}
            empty={
              <div className="mt-3 flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed px-4 py-8 text-center sm:px-6 sm:py-12">
                <div className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <FolderOpen animateOnView className="size-5" aria-hidden />
                </div>
                <p className="text-sm text-muted-foreground">{t("home.noRecent")}</p>
                <Button asChild size="sm" variant="outline">
                  <Link to="/video-maker">{t("home.videoMaker.cta")}</Link>
                </Button>
              </div>
            }
          />
        </Suspense>
      </section>
    </div>
  );
}
