import React, { memo, useState, useMemo, useRef, useEffect } from 'react';
import { useRecoilValue } from 'recoil';
import { OGDialog, OGDialogTemplate, useToastContext } from '@librechat/client';
import { PermissionTypes, Permissions, apiBaseUrl } from 'librechat-data-provider';
import Mermaid, { MermaidErrorBoundary } from '~/components/Messages/Content/Mermaid';
import CodeBlock from '~/components/Messages/Content/CodeBlock';
import useHasAccess from '~/hooks/Roles/useHasAccess';
import { useFileDownload, useGetStartupConfig } from '~/data-provider';
import { useCodeBlockContext } from '~/Providers';
import { handleDoubleClick, triggerDownload } from '~/utils';
import { useLocalize } from '~/hooks';
import store from '~/store';

type TCodeProps = {
  inline?: boolean;
  className?: string;
  children: React.ReactNode;
};

const isSingleLineCode = (children: React.ReactNode): boolean => {
  if (typeof children === 'string') {
    return !children.includes('\n');
  }
  if (Array.isArray(children)) {
    return children.every((child) => typeof child === 'string' && !child.includes('\n'));
  }
  return false;
};

export const code: React.ElementType = memo(function MarkdownCode({
  className,
  children,
}: TCodeProps) {
  const canRunCode = useHasAccess({
    permissionType: PermissionTypes.RUN_CODE,
    permission: Permissions.USE,
  });
  const match = /language-(\w+)/.exec(className ?? '');
  const lang = match && match[1];
  const isMath = lang === 'math';
  const isMermaid = lang === 'mermaid';
  const isSingleLine = isSingleLineCode(children);

  const { getNextIndex, resetCounter } = useCodeBlockContext();
  const blockIndex = useRef(getNextIndex(isMath || isMermaid || isSingleLine)).current;

  useEffect(() => {
    resetCounter();
  }, [children, resetCounter]);

  if (isMath) {
    return <>{children}</>;
  } else if (isMermaid) {
    const content = typeof children === 'string' ? children : String(children);
    return (
      <MermaidErrorBoundary code={content}>
        <Mermaid id={`mermaid-${blockIndex}`}>{content}</Mermaid>
      </MermaidErrorBoundary>
    );
  } else if (isSingleLine) {
    return (
      <code onDoubleClick={handleDoubleClick} className={className}>
        {children}
      </code>
    );
  } else {
    return (
      <CodeBlock
        lang={lang ?? 'text'}
        codeChildren={children}
        blockIndex={blockIndex}
        allowExecution={canRunCode}
      />
    );
  }
});
code.displayName = 'MarkdownCode';

export const codeNoExecution: React.ElementType = memo(function MarkdownCodeNoExecution({
  className,
  children,
}: TCodeProps) {
  const match = /language-(\w+)/.exec(className ?? '');
  const lang = match && match[1];

  if (lang === 'math') {
    return children;
  } else if (lang === 'mermaid') {
    const content = typeof children === 'string' ? children : String(children);
    return <Mermaid>{content}</Mermaid>;
  } else if (isSingleLineCode(children)) {
    return (
      <code onDoubleClick={handleDoubleClick} className={className}>
        {children}
      </code>
    );
  } else {
    return <CodeBlock lang={lang ?? 'text'} codeChildren={children} allowExecution={false} />;
  }
});
codeNoExecution.displayName = 'MarkdownCodeNoExecution';

type TAnchorProps = {
  href: string;
  children: React.ReactNode;
};

export const a: React.ElementType = memo(function MarkdownAnchor({ href, children }: TAnchorProps) {
  const user = useRecoilValue(store.user);
  const { showToast } = useToastContext();
  const localize = useLocalize();
  const { data: startupConfig } = useGetStartupConfig();
  const confirmLinks = startupConfig?.interface?.confirmLinks === true;
  const confirmLinksNote = startupConfig?.interface?.confirmLinksNote;

  const {
    file_id = '',
    filename = '',
    filepath,
  } = useMemo(() => {
    const pattern = new RegExp(`(?:files|outputs)/${user?.id}/([^\\s]+)`);
    const match = href.match(pattern);
    if (match && match[0]) {
      const path = match[0];
      const parts = path.split('/');
      const name = parts.pop();
      const file_id = parts.pop();
      return { file_id, filename: name, filepath: path };
    }
    return { file_id: '', filename: '', filepath: '' };
  }, [user?.id, href]);

  const { refetch: downloadFile } = useFileDownload(user?.id ?? '', file_id, { direct: false });
  const props: { target?: string; onClick?: React.MouseEventHandler } = { target: '_blank' };

  const [showLinkDialog, setShowLinkDialog] = useState(false);

  if (!file_id || !filename) {
    if (!confirmLinks) {
      return (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      );
    }
    return (
      <>
        <a
          href={href}
          onClick={(e) => {
            e.preventDefault();
            setShowLinkDialog(true);
          }}
          rel="noopener noreferrer"
          {...props}
        >
          {children}
        </a>
        <OGDialog open={showLinkDialog} onOpenChange={setShowLinkDialog}>
          <OGDialogTemplate
            title={localize('com_ui_confirm_link')}
            className="max-w-[450px]"
            main={
              <div className="space-y-2 text-sm text-text-secondary">
                <p>{localize('com_ui_confirm_link_warning')}</p>
                <p className="break-all rounded bg-surface-tertiary px-3 py-2 font-mono text-xs text-text-primary">
                  {href}
                </p>
                <p className="text-xs italic text-text-tertiary">
                  {confirmLinksNote ?? localize('com_ui_confirm_link_note')}
                </p>
              </div>
            }
            selection={{
              selectHandler: () => window.open(href, '_blank', 'noopener,noreferrer'),
              selectText: localize('com_ui_open_link'),
            }}
          />
        </OGDialog>
      </>
    );
  }

  const handleDownload = async (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    try {
      const stream = await downloadFile();
      if (stream.data == null || stream.data === '') {
        console.error('Error downloading file: No data found');
        showToast({
          status: 'error',
          message: localize('com_ui_download_error'),
        });
        return;
      }
      triggerDownload(stream.data, filename);
    } catch (error) {
      console.error('Error downloading file:', error);
    }
  };

  props.onClick = handleDownload;
  props.target = '_blank';

  const domainServerBaseUrl = `${apiBaseUrl()}/api`;

  return (
    <a
      href={
        filepath?.startsWith('files/')
          ? `${domainServerBaseUrl}/${filepath}`
          : `${domainServerBaseUrl}/files/${filepath}`
      }
      {...props}
    >
      {children}
    </a>
  );
});
a.displayName = 'MarkdownAnchor';

type TParagraphProps = {
  children: React.ReactNode;
};

export const p: React.ElementType = memo(function MarkdownParagraph({ children }: TParagraphProps) {
  return <p className="mb-2 whitespace-pre-wrap">{children}</p>;
});
p.displayName = 'MarkdownParagraph';

type TTableProps = {
  children: React.ReactNode;
};

export const table: React.ElementType = memo(function MarkdownTable({ children }: TTableProps) {
  return (
    <div className="markdown-table-wrapper w-full max-w-full">
      <table>{children}</table>
    </div>
  );
});
table.displayName = 'MarkdownTable';

type TImageProps = {
  src?: string;
  alt?: string;
  title?: string;
  className?: string;
  style?: React.CSSProperties;
};

export const img: React.ElementType = memo(function MarkdownImage({
  src,
  alt,
  title,
  className,
  style,
}: TImageProps) {
  const [loaded, setLoaded] = useState(false);
  const { data: startupConfig } = useGetStartupConfig();
  const confirmImages = startupConfig?.interface?.confirmImages === true;
  const confirmImagesNote = startupConfig?.interface?.confirmImagesNote;
  const localize = useLocalize();
  // Get the base URL from the API endpoints
  const baseURL = apiBaseUrl();

  // If src starts with /images/, prepend the base URL
  const fixedSrc = useMemo(() => {
    if (!src) return src;

    // If it's already an absolute URL or doesn't start with /images/, return as is
    if (src.startsWith('http') || src.startsWith('data:') || !src.startsWith('/images/')) {
      return src;
    }

    // Prepend base URL to the image path
    return `${baseURL}${src}`;
  }, [src, baseURL]);

  const [showImageDialog, setShowImageDialog] = useState(false);

  if (confirmImages && !loaded) {
    return (
      <>
        <button
          onClick={() => setShowImageDialog(true)}
          className="my-1 flex h-32 w-64 items-center justify-center rounded-xl border border-border-medium bg-surface-primary text-sm text-text-secondary hover:border-border-heavy"
        >
          {localize('com_ui_show_image')}
        </button>
        <OGDialog open={showImageDialog} onOpenChange={setShowImageDialog}>
          <OGDialogTemplate
            title={localize('com_ui_confirm_image')}
            className="max-w-[450px]"
            main={
              <div className="space-y-2 text-sm text-text-secondary">
                <p>{localize('com_ui_confirm_image_warning')}</p>
                <p className="break-all rounded bg-surface-tertiary px-3 py-2 font-mono text-xs text-text-primary">
                  {fixedSrc}
                </p>
                <p className="text-xs italic text-text-tertiary">
                  {confirmImagesNote ?? localize('com_ui_confirm_image_note')}
                </p>
              </div>
            }
            selection={{
              selectHandler: () => {
                setLoaded(true);
                setShowImageDialog(false);
              },
              selectText: localize('com_ui_load_image'),
            }}
          />
        </OGDialog>
      </>
    );
  }

  return <img src={fixedSrc} alt={alt} title={title} className={className} style={style} />;
});
img.displayName = 'MarkdownImage';
