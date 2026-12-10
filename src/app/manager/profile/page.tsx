"use client"

import * as React from "react"
import { PageHeader } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { useToast } from "@/hooks/use-toast"
import { useUser, useFirestore, useDoc, useStorage } from "@/firebase"
import { doc, updateDoc, serverTimestamp } from "firebase/firestore"
import { ref, uploadBytesResumable } from "firebase/storage"
import { useAvatarUrl, validateAvatarFile, AVATAR_ACCEPT_ATTRIBUTE } from "@/hooks/use-avatar-url"
import type { User as UserDef } from "@/lib/definitions"
import { ShieldCheck, Mail, User, Lock, Camera, Loader2 } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { Progress } from "@/components/ui/progress"

export default function ManagerProfilePage() {
  const { toast } = useToast();
  const { user: authUser, loading: authLoading } = useUser();
  const firestore = useFirestore();
  const storage = useStorage();
  
  const managerPath = authUser?.uid ? `users/${authUser.uid}` : '';
  const { data: manager, loading: managerLoading } = useDoc<UserDef>(managerPath);

  const [displayName, setDisplayName] = React.useState("");
  const [email, setEmail] = React.useState("");

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);
  const [uploadProgress, setUploadProgress] = React.useState(0);

  const savedAvatarUrl = useAvatarUrl(manager?.avatarUrl);
  const displayAvatarUrl = previewUrl || savedAvatarUrl;

  React.useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  React.useEffect(() => {
     if(manager) {
        setDisplayName(manager.displayName || "");
        setEmail(authUser?.email || "");
     }
  }, [manager, authUser]);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const validation = validateAvatarFile(file);
      if (!validation.valid) {
        toast({
          variant: "destructive",
          title: validation.title,
          description: validation.description,
        });
        event.target.value = "";
        return;
      }
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
      setSelectedFile(file);
      const newPreview = URL.createObjectURL(file);
      setPreviewUrl(newPreview);
    }
  };

  const handleSaveChanges = async () => {
    if (!authUser || !firestore || !storage) {
      toast({ variant: "destructive", title: "AUTH FAILURE", description: "Identity check failed." });
      return;
    }
    if (selectedFile) {
      const validation = validateAvatarFile(selectedFile);
      if (!validation.valid) {
        toast({
          variant: "destructive",
          title: validation.title,
          description: validation.description,
        });
        return;
      }
    }
    setIsSaving(true);
    setUploadProgress(0);

    try {
      let finalAvatarUrl = manager?.avatarUrl || "";
      
      if (selectedFile) {
        const storagePath = `profile-photos/${authUser.uid}`;
        const storageRef = ref(storage, storagePath);
        const uploadTask = uploadBytesResumable(storageRef, selectedFile);

        await new Promise<void>((resolve, reject) => {
          uploadTask.on(
            "state_changed",
            (snapshot) => {
              const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
              setUploadProgress(progress);
            },
            (error) => {
              toast({ variant: "destructive", title: "UPLOAD FAILED", description: error.message });
              reject(error);
            },
            () => {
              finalAvatarUrl = storagePath;
              resolve();
            }
          );
        });
      }

      const userDocRef = doc(firestore, "users", authUser.uid);
      await updateDoc(userDocRef, {
        displayName: displayName,
        avatarUrl: finalAvatarUrl,
        updatedAt: serverTimestamp()
      });

      toast({
        title: "STRATEGIC DOSSIER UPDATED",
        description: "Management records modified successfully.",
      });
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
      setSelectedFile(null);
      setUploadProgress(0);
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "PROTOCOL ERROR",
        description: error.message || "Could not save management records.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (authLoading || (authUser && !managerPath) || (managerPath && managerLoading)) {
    return (
      <div className="space-y-10">
        <PageHeader title="AUTHORIZING STRATEGIC ACCESS" description="Synchronizing manager identity..." />
        <div className="grid gap-8 lg:grid-cols-3">
           <Skeleton className="h-[400px] w-full bg-white/5" />
           <Skeleton className="h-[400px] lg:col-span-2 w-full bg-white/5" />
        </div>
      </div>
    );
  }

  if (!authUser) {
     return (
       <div className="flex flex-col items-center justify-center h-[60vh] text-center space-y-4">
         <div className="p-4 rounded-full bg-destructive/10 border border-destructive/20 text-destructive mb-4">
           <Lock className="w-12 h-12" />
         </div>
         <h1 className="text-2xl font-black uppercase tracking-tighter font-headline text-white">Manager Authorization Required</h1>
         <Button asChild className="mt-4 bg-primary hover:bg-primary/90">
            <a href="/landing">Return to Portal</a>
         </Button>
       </div>
     );
  }

  if (!manager) {
    return <PageHeader title="DOSSIER NOT FOUND" description="Could not locate management records." />
  }

  const userInitial = displayName ? displayName.charAt(0) : 'M';

  return (
    <div className="space-y-10">
      <PageHeader
        title="MANAGER DOSSIER"
        description="Strategic identity and credential management."
      >
        <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-primary/10 border border-primary/20">
          <ShieldCheck className="w-4 h-4 text-primary" />
          <span className="text-[10px] font-black text-primary tracking-widest uppercase">Strategic Command</span>
        </div>
      </PageHeader>

      <div className="grid gap-8 lg:grid-cols-3">
        <Card className="lg:col-span-1 border-white/5 bg-black/40 backdrop-blur-md flex flex-col items-center p-8">
          <div className="relative group">
            <Avatar className="h-40 w-40 border-2 border-white/5 group-hover:border-primary/50 transition-all duration-500 shadow-2xl overflow-hidden">
              <AvatarImage src={displayAvatarUrl || undefined} alt={displayName} className="object-cover" />
              <AvatarFallback className="text-4xl font-black bg-white/5">{userInitial}</AvatarFallback>
            </Avatar>
            <div className="absolute inset-0 rounded-full bg-primary/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer" onClick={() => fileInputRef.current?.click()}>
               <Camera className="w-8 h-8 text-white" />
            </div>
          </div>
          
          <div className="mt-8 text-center space-y-1">
            <h2 className="text-xl font-black tracking-tighter uppercase font-headline text-white">{displayName}</h2>
            <p className="text-[10px] font-bold text-primary tracking-[0.3em] uppercase">Commanding Officer • Manager</p>
          </div>

          <div className="w-full mt-8 space-y-4">
             {uploadProgress > 0 && uploadProgress < 100 && (
              <div className="space-y-2">
                <div className="flex justify-between text-[10px] font-black uppercase tracking-widest text-primary">
                  <span>Securing Credentials</span>
                  <span>{Math.round(uploadProgress)}%</span>
                </div>
                <Progress value={uploadProgress} className="h-1 bg-white/5" />
              </div>
            )}
            <Button 
              type="button" 
              variant="outline" 
              className="w-full border-white/10 hover:bg-white/5 text-[10px] font-black tracking-widest uppercase h-11" 
              onClick={() => fileInputRef.current?.click()}
              disabled={isSaving}
            >
              Update Photo
            </Button>
          </div>
          <Input id="picture" type="file" className="hidden" ref={fileInputRef} onChange={handleFileChange} accept={AVATAR_ACCEPT_ATTRIBUTE} />
        </Card>

        <Card className="lg:col-span-2 border-white/5 bg-black/40 backdrop-blur-md">
          <CardHeader className="border-b border-white/5 pb-6">
            <CardTitle className="text-sm font-black tracking-widest uppercase font-headline">Strategic Credentials</CardTitle>
            <CardDescription className="text-[10px] uppercase tracking-widest">Update strategic identity records.</CardDescription>
          </CardHeader>
          <CardContent className="pt-8 space-y-8">
            <div className="grid gap-8 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="name" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 flex items-center gap-2">
                  <User className="w-3 h-3" /> Manager Name
                </Label>
                <Input 
                  id="name" 
                  value={displayName} 
                  onChange={(e) => setDisplayName(e.target.value)} 
                  className="bg-white/5 border-white/10 h-11 focus:border-primary/50 text-sm"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email" className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 flex items-center gap-2">
                  <Mail className="h-3 w-3" /> Secure Email
                </Label>
                <Input 
                  id="email" 
                  type="email" 
                  value={email} 
                  onChange={(e) => setEmail(e.target.value)}
                  className="bg-white/5 border-white/10 h-11 focus:border-primary/50 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end pt-4">
              <Button 
                onClick={handleSaveChanges} 
                disabled={isSaving}
                className="bg-primary hover:bg-primary/90 text-primary-foreground font-black tracking-[0.2em] uppercase px-8 h-12 min-w-[200px]"
              >
                {isSaving ? (
                  <div className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Synchronizing...</span>
                  </div>
                ) : 'UPDATE STRATEGIC FILE'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
