import { create } from 'zustand';

interface ProfileSetupState {
  preferredLanguage: string[];
  dateOfBirth: string;
  address: string;
  gender: string;
  interests: string[];
  foodPreferences: string[];
  displayName: string;
  bio: string;
  profileImageUrl: string;

  // Actions
  setLanguage: (languages: string[]) => void;
  setAboutYou: (data: { dateOfBirth: string; address: string; gender: string }) => void;
  setInterests: (interests: string[]) => void;
  setFoodPreferences: (prefs: string[]) => void;
  setProfile: (data: { displayName: string; bio: string; profileImageUrl: string }) => void;
  reset: () => void;
}

const initialState = {
  preferredLanguage: [],
  dateOfBirth: '',
  address: '',
  gender: '',
  interests: [],
  foodPreferences: [],
  displayName: '',
  bio: '',
  profileImageUrl: '',
};

export const useProfileSetupStore = create<ProfileSetupState>((set) => ({
  ...initialState,

  setLanguage: (languages) => set({ preferredLanguage: languages }),

  setAboutYou: (data) =>
    set({
      dateOfBirth: data.dateOfBirth,
      address: data.address,
      gender: data.gender,
    }),

  setInterests: (interests) => set({ interests }),

  setFoodPreferences: (prefs) => set({ foodPreferences: prefs }),

  setProfile: (data) =>
    set({
      displayName: data.displayName,
      bio: data.bio,
      profileImageUrl: data.profileImageUrl,
    }),

  reset: () => set(initialState),
}));
