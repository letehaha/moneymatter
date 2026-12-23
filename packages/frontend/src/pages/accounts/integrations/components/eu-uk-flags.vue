<template>
  <span class="inline-flex items-center gap-1">
    <img
      v-for="code in ['eu', 'gb']"
      :key="code"
      :src="`/img/flags/${code}.svg`"
      alt=""
      class="h-3 w-[18px] rounded-[2px] object-cover"
    />
  </span>
</template>
